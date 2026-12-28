"""GalNet News server, for this PC only unless --lan is set. The game never waits for a web client."""
import argparse
from contextlib import ExitStack, contextmanager
import ipaddress
import json
import logging
from logging.handlers import RotatingFileHandler
import mmap
import os
import socket
import sqlite3
import struct
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
if __package__:
    from . import editor_cli, editor as front_editor
    from .newsroom import Newsroom, valid, HOURS, DEFAULT_HOURS, FACTIONS, ARTICLE_LIMIT
    from .history import SaveHistory, ui_reload
    from . import rewrite, incidents, intel, combat, frontpage, collection, risk, invasions, strategy, livemap, icons, fleet, stations
else:
    import editor_cli, editor as front_editor
    from newsroom import Newsroom, valid, HOURS, DEFAULT_HOURS, FACTIONS, ARTICLE_LIMIT
    from history import SaveHistory, ui_reload
    import rewrite, incidents, intel, combat, frontpage, collection, risk, invasions, strategy, livemap, icons, fleet, stations

ROOT = Path(__file__).resolve().parent


def data_folder():
    if not getattr(sys, "frozen", False):
        return ROOT / "data"
    folder = Path(os.getenv("LOCALAPPDATA", ""))
    if not folder.is_absolute():  # Some launchers start the game without it.
        import ctypes
        name = ctypes.create_unicode_buffer(32768)
        failed = ctypes.windll.shell32.SHGetFolderPathW(None, 28, None, 0, name)
        folder = Path.home() / "AppData/Local" if failed else Path(name.value)
    return folder / "GalNet"


class GameExited(Exception):
    """Unwind the server loop on its owner thread so SQLite closes normally."""


def check_game(handle):
    if handle is not None:
        import _winapi
        if _winapi.WaitForSingleObject(handle, 0) == _winapi.WAIT_OBJECT_0:
            raise GameExited


CHANNEL = r"Local\X4Mods.GalNet.v1"
COLLECTION_CHANNEL = r"Local\X4Mods.GalNet.Collection.v1"
CAPACITY = 65536
IDLE = 20  # Seconds without a reader before the pages stop being rebuilt. Recording never stops.
FILES = {"/": ("index.html", "text/html"), "/app.mjs": ("app.mjs", "text/javascript"),
         "/feed.mjs": ("feed.mjs", "text/javascript"), "/app.css": ("app.css", "text/css"),
         "/split.mjs": ("split.mjs", "text/javascript"), "/split.css": ("split.css", "text/css"),
         "/risk.mjs": ("risk.mjs", "text/javascript"),
         "/invasions.mjs": ("invasions.mjs", "text/javascript"),
         "/pages.mjs": ("pages.mjs", "text/javascript"), "/pages.css": ("pages.css", "text/css"),
         "/industry.mjs": ("industry.mjs", "text/javascript"), "/table.mjs": ("table.mjs", "text/javascript"),
         "/profile.mjs": ("profile.mjs", "text/javascript"), "/trend.mjs": ("trend.mjs", "text/javascript"),
         "/galaxy.mjs": ("galaxy.mjs", "text/javascript"),
         "/map": ("map.html", "text/html"), "/map.mjs": ("map.mjs", "text/javascript"), "/map.css": ("map.css", "text/css"),
         "/fleet": ("fleet.html", "text/html"), "/fleet.mjs": ("fleet.mjs", "text/javascript"), "/alarm.mjs": ("alarm.mjs", "text/javascript"),
         "/earnings.mjs": ("earnings.mjs", "text/javascript"), "/station.mjs": ("station.mjs", "text/javascript"), "/station.css": ("station.css", "text/css"), "/fleet.css": ("fleet.css", "text/css"),
         "/atlas.mjs": ("atlas.mjs", "text/javascript"), "/atlas.json": ("atlas.json", "application/json"),
         "/icons.mjs": ("icons.mjs", "text/javascript"), "/iconnames.json": ("iconnames.json", "application/json"),
         "/galnet-news.svg": ("galnet-news.svg", "image/svg+xml"), "/galnet-map.svg": ("galnet-map.svg", "image/svg+xml"),
         "/favicon.svg": ("favicon.svg", "image/svg+xml")}
RANGES = {f"/snapshot?hours={n}&view={view}&channel={channel}": (n, view, channel)
          for n in HOURS for view in frontpage.VIEWS for channel in ("", *FACTIONS)}
RANGES.update({path + query: (*args, *panel) for path, args in RANGES.items()
               for query, panel in (("&losses=1", (True,)), ("&risk=1", (False, True)),
                                    ("&invasions=1", (False, False, True)),
                                    *((f"&page={page}", (False, False, False, page)) for page in strategy.PARTS))})
RANGES.update({f"/snapshot?hours={n}": (n, "front", "") for n in HOURS})
RANGES["/snapshot"] = (DEFAULT_HOURS, "front", "")
MAPS = {"/map/frame": DEFAULT_HOURS} | {f"/map/frame?hours={n}": n for n in HOURS}


def read_frame(page):
    revision, length = struct.unpack_from("<II", page)
    if not revision or revision % 2 or not 0 < length <= CAPACITY - 8:
        return None
    payload = page[8:8 + length]
    if struct.unpack_from("<I", page)[0] != revision:
        return None
    data = json.loads(payload)
    if (isinstance(data, dict) and data.get("schema") == 1
            and abs(time.time() * 1000 - data["published"]) < 10000):
        return data
    return None


def snapshot():
    try:
        with mmap.mmap(-1, CAPACITY, tagname=CHANNEL, access=mmap.ACCESS_READ) as page:
            return read_frame(page)
    except (OSError, KeyError, ValueError, TypeError, OverflowError, RecursionError):
        return None


def collect(frame, current):
    """Only copy unseen rows from the same session, up to this snapshot's cursor."""
    head = frame.get("collection")
    if not collection.valid(head):
        return []
    old = current.get("collection") if current and current["session"] == frame["session"] and current["time"] <= frame["time"] else None
    after = old["through"] if collection.valid(old) else 0
    if head["through"] <= after:
        return []
    try:
        with mmap.mmap(-1, collection.SLOTS * collection.STRIDE, tagname=COLLECTION_CHANNEL,
                       access=mmap.ACCESS_READ) as page:
            return list(collection.read(page, frame["session"], after, head["through"], frame["time"]))
    except (OSError, ValueError, struct.error):
        return []  # The collector counts the gap and discards incomplete sweeps.


def requested(path):
    """The arguments of a snapshot request, or None. Only a profile names a faction."""
    path, _, faction = path.partition("&faction=")
    args = RANGES.get(path)
    if args is None or bool(faction) != path.endswith("&page=profile") or len(faction) > 40 or not faction.isascii():
        return None
    return (*args, faction) if faction else args


def nested(scores):
    rows = {}
    for (a, b), score in scores.items():
        rows.setdefault(a, {})[b] = score
    return rows


def network_address():
    """This PC's address on the network it reaches the internet through. A PC often has several, such as one for
    WSL that no phone can reach. Connecting a UDP socket picks a route without sending anything."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 9))
            return probe.getsockname()[0]
    except OSError:
        return None


def select_page(frame, pool, hours=DEFAULT_HOURS, view="front", channel=""):
    """Keep editorial selection identical for readers and the optional front-page editor."""
    here, assets = frame["sector"], frame.get("assets", {})
    stakes = {i["id"]: intel.stake(i, here, assets, frame.get("playerOrganization")) for i in pool}
    return frontpage.select(pool, frame["time"], hours, view, channel, here,
                            {k: bonus for k, (_, bonus) in stakes.items()}), stakes


class Companion(ThreadingHTTPServer):
    """Sample on the server loop, even with zero tabs open. Readers share one edition."""

    allow_reuse_address = sys.platform != "win32"

    def server_bind(self):
        if sys.platform == "win32":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        # HTTPServer looks up its own name here, which can take seconds. Nothing uses the name.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def __init__(self, desk, address=("127.0.0.1", 8474), history=None, lan=False):
        self.desk = desk
        self.live = True
        self.editor = None
        self.lan = lan
        self.game_handle = None
        self.history = history
        self.publication = None
        self.board, self.operations = risk.Board(), invasions.Board()
        self.version = self.ledger = None
        self.next_sample = 0
        self.loading = None
        self.last_read, self.refreshed = time.monotonic(), threading.Event()
        self.refreshed.set()
        # Only the pages that show the strategy figures need them, so skip the work until one is open.
        self.last_page, self.planned, self.strategies = float("-inf"), threading.Event(), strategy.Board()
        self.last_market = float("-inf")
        # The fleet page needs the stations but no news, so it does not wake the rest.
        self.last_fleet, self.stations, self.station_key, self.earnings = float("-inf"), b"null", None, stations.Board()
        self.next_warning = 0
        self.timings, self.next_report = {}, time.monotonic() + 60
        super().__init__(address, Handler)

    @contextmanager
    def timed(self, stage):
        """Measure a stage while debug logging is on. Request threads may lose a count to each other."""
        if not logging.root.isEnabledFor(logging.DEBUG):
            yield
            return
        start = time.perf_counter()
        try:
            yield
        finally:
            spent = (time.perf_counter() - start) * 1000
            count, total, peak = self.timings.get(stage, (0, 0, 0))
            self.timings[stage] = count + 1, total + spent, max(peak, spent)

    def report(self):
        now = time.monotonic()
        if now < self.next_report or not logging.root.isEnabledFor(logging.DEBUG):
            return
        self.next_report = now + 60
        timings, self.timings = self.timings, {}
        if timings:
            logging.debug("Companion timings, count and mean / peak ms: %s", ", ".join(
                f"{stage} {count}x {total / count:.2f} / {peak:.2f}" for stage, (count, total, peak) in timings.items()))

    def wake(self, page=None, market=False):
        """A timed-out reader must not receive an edition from before the idle period."""
        self.last_read = time.monotonic()
        if market:
            if self.last_read - self.last_market > IDLE:
                self.planned.clear()
            self.last_market = self.last_read
        if page:
            self.last_page = self.last_read
        return self.refreshed.wait(2) and (not page or self.planned.wait(2))

    @property
    def body(self):
        return self.response(DEFAULT_HOURS, "front", "")

    def response(self, hours, view, channel, losses=False, trade=False, plans=False, page=None, faction=None):
        # Request threads only see immutable snapshots. The server loop owns SQLite.
        publication = self.publication
        if publication is None:
            # The page tells a companion that is still at work from one that has never seen a game.
            return b'{"waiting": "game"}' if self.desk and not self.desk.frame else b"null"
        frame, pool, war = publication
        items, stakes = select_page(frame, pool, hours, view, channel)
        if self.editor and (hours, view, channel) == (DEFAULT_HOURS, "front", ""):
            items = self.editor.display(frame["run"], items)
        # Threads were built over the full archive. Links open the sector at
        # the selected range, so only offer destinations available there.
        cutoff = frame["time"] - hours * 3600
        def present(item):
            result = dict(item, title=combat.headline(item, frame["time"]))
            if stakes[item["id"]][0]:
                result["stake"] = stakes[item["id"]][0]
            if "thread" in item:
                result["thread"] = [e for e in item["thread"] if cutoff <= e["time"] <= frame["time"]]
            return result
        items = [present(item) for item in items]
        extra = dict(places=frontpage.tally(pool, frame["time"], hours),
                     publicPlaces=frontpage.tally(pool, frame["time"], hours, public=True),
                     wire=[present(i) for i in frontpage.wire(pool, frame["time"], hours, items, channel=channel)]
                     if view == "front" else [])
        # Only the open panel needs the breakdown. Keep the shared edition immutable.
        ledger = dict(war.get(hours) or {})
        if losses:
            # These links open full, already joined articles. Use the entire archive
            # in range, including reports that missed the front page.
            wars = {i["id"] for i in pool if i["tag"] == "War" and cutoff <= i["time"] <= frame["time"]}
            extra["lossReports"] = [
                dict(id=i["id"], title=i["title"], time=i["time"], tag=i["tag"], location=i.get("location"),
                     facts={k: v for k, v in i.get("facts", {}).items() if k in
                            ("credits", "destroyedCredits", "unpriced", "stations", "sides", "byOwner", "breakdown")}
                     | ({"public": {"title": i["facts"]["public"]["title"]}} if i.get("facts", {}).get("public") else {}))
                for i in pool if cutoff <= i["time"] <= frame["time"] and i["tag"] in ("Battle", "Losses", "War")
                and i.get("coveredByWar") not in wars]
        else:
            ledger.pop("losses", None)
        risks, operations = ledger.pop("risk", None), ledger.pop("invasions", None)
        figures = ledger.pop("strategy", None)
        if page and figures:
            extra["strategy"] = strategy.view(figures, page, faction)
        if faction:
            extra.update(profile=faction, profileReports=strategy.stories(pool, faction, cutoff, frame["time"]))
        if trade:
            extra.update(risk=risks, riskReports=risk.stories(pool, cutoff, frame["time"]))
            if figures:
                extra["market"] = figures.get("market")
        if plans:
            extra.update(invasions=operations, invasionReports=invasions.reports(pool, cutoff, frame["time"]))
        if self.lan and (address := network_address()):
            extra["lan"] = f"http://{address}:{self.server_port}"
        return json.dumps(dict(frame, **extra, war=ledger, news=items, newsroomVersion="1.16", hours=hours, view=view, channel=channel,
                               limit=frontpage.SIZE if view == "front" else ARTICLE_LIMIT)).encode()

    def accept(self, frame, now):
        # X4 exposes player and sector before the universe has finished loading.
        # Faction counts and the mission board can change at a frozen game time.
        # Establish the opening survey only after the simulation starts moving.
        if not valid(frame):
            return
        current = self.desk.frame
        if not current or current["session"] != frame["session"] or frame["time"] < current["time"]:
            if (not self.loading or self.loading[0] != frame["session"]
                    or frame["time"] <= self.loading[1]):
                if self.history and current and not self.loading and current["session"] != frame["session"]:
                    self.history.finish(self.desk)
                self.loading = (frame["session"], frame["time"])
                return
        resumed = bool(current and current["session"] != frame["session"] and
                       ui_reload(self.history.profile if self.history else None, current, frame))
        self.loading = None
        self.desk.observe(frame, now, resumed=resumed, samples=collect(frame, current))

    def read_stations(self, current):
        readings = self.desk.collector.stations
        key = self.desk.run, readings.version, current["time"] // 60
        if key != self.station_key:
            sources = list(collection.sources(self.desk.db, self.desk.run, current["time"]))
            profit = self.earnings.read(self.desk.db, sources, (stations.RECENT,))[stations.RECENT]
            self.stations = stations.page(readings, profit) if readings.run == self.desk.run else b"null"
            self.station_key = key

    def service_actions(self):
        check_game(self.game_handle)
        if time.monotonic() < self.next_sample:
            return
        self.next_sample = time.monotonic() + 0.4
        self.report()
        try:
            now = time.time()
            if now >= self.desk.next_prune:
                with self.timed("prune"):
                    self.desk.prune(now)
            with self.timed("record"):
                frame = snapshot() if self.live else None
                if frame:
                    self.accept(frame, now)
            current = self.desk.frame
            if not current:
                return
            stale = bool(self.loading) or abs(now * 1000 - current["published"]) >= 10000
            if self.history and not stale and not self.loading:
                self.history.poll(self.desk)
            if time.monotonic() - self.last_fleet <= IDLE:
                with self.timed("stations"):
                    self.read_stations(current)
            if time.monotonic() - self.last_read > IDLE:
                self.refreshed.clear()
                return
            # data_version changes when the AI worker commits on its own connection.
            version = (self.desk.run, self.desk.news_revision,
                       self.desk.db.execute("PRAGMA data_version").fetchone()[0])
            if version != self.version:
                with self.timed("edition"):
                    self.pool = self.desk.edition(max(HOURS), ARTICLE_LIMIT)["news"]
                self.version = version
            # The window slides with the clock even when nothing new happens.
            measurements = current.get("collection") or {}
            ledger = (*version, current["time"] // 15, stale, self.desk.inventory_ready, self.desk.plans,
                      self.desk.assets, measurements.get("fleetTime"), measurements.get("forceTime"),
                      measurements.get("localTime"), measurements.get("resourceTime"), current.get("resourceFeed"),
                      measurements.get("factoryTime"), (getattr(self.desk, "factories", None) or {}).get("time"),
                      time.monotonic() - self.last_market <= IDLE, time.monotonic() - self.last_page <= IDLE)
            if ledger != self.ledger:
                with self.timed("risk"):
                    risks = self.board.read(self.desk, HOURS, stale=stale)
                with self.timed("invasions"):
                    operations = self.operations.read(self.desk, stale=stale)
                with self.timed("war"):
                    self.war = {hours: dict(self.desk.war(hours), risk=risks[hours], invasions=operations)
                                for hours in HOURS}
                if ledger[-1]:
                    with self.timed("strategy"):
                        for hours, figures in self.strategies.read(self.desk, HOURS, risks, market=ledger[-2]).items():
                            self.war[hours]["strategy"] = figures
                else:
                    self.planned.clear()
                self.ledger = ledger
            end = (current["time"] // 60 + 1) * 60 if current.get("watching") else self.desk.end
            frame = dict(current, run=self.desk.run, stale=stale, ai=bool(self.desk.model),
                         window=self.desk.window, nextEdition=end, owners=self.desk.owners,
                         plans=self.desk.plans, scores=nested(self.desk.scores), assets=self.desk.assets)
            if self.editor:
                frame.update(ai=True, editor=self.editor.label)
                self.editor.update(frame, self.pool)
            self.publication = (frame, self.pool, self.war)
            if self.ledger[-1]:
                self.planned.set()
            self.refreshed.set()
        except sqlite3.Error:
            # A full disk or a locked file fails on every sample. Do not fill the log with it.
            if time.monotonic() >= self.next_warning:
                logging.exception("Could not record GalNet News data")
                self.next_warning = time.monotonic() + 60
            self.publication = None
            self.version = self.ledger = None
            self.planned.set()
            self.refreshed.set()


class Handler(BaseHTTPRequestHandler):
    timeout = 30  # A phone that leaves the network must not hold a thread.

    def permitted(self):
        """The link must name this PC or the address it was reached at. A website that points its own name here
        gets nothing. Neither does the internet, even when a router forwards the port."""
        client = ipaddress.ip_address(self.client_address[0])
        # Any program can claim to ask for localhost. Only one on this PC can mean it.
        hosts = ["127.0.0.1", "localhost"] if client.is_loopback else []
        if self.server.lan and not client.is_global:
            hosts.append(self.connection.getsockname()[0])
        return self.headers.get("Host") in [f"{host}:{self.server.server_port}" for host in hosts]

    def do_GET(self):
        if not self.permitted():
            return self.send_error(403)
        if args := requested(self.path):
            # Trade risk and My Empire share Economy's market panel.
            market = (len(args) > 4 and args[4]) or (len(args) > 6 and "market" in strategy.PARTS[args[6]])
            ready = self.server.wake(page=args[6:] or market, market=market)
            with self.server.timed("news response"):
                # Without a game, the figures of a page never become ready. The answer still says why.
                body = self.server.response(*args) if ready or not self.server.publication else b"null"
            mime = "application/json"
        elif self.path == "/map/live":
            body, mime = livemap.body() if self.server.live else b"null", "application/json"
        elif self.path == "/fleet/live":
            body, mime = fleet.body() if self.server.live else b"null", "application/json"
        elif self.path == "/fleet/stations":
            self.server.last_fleet = time.monotonic()
            body, mime = self.server.stations, "application/json"
        elif self.path in MAPS:
            ready = self.server.wake()
            with self.server.timed("map response"):
                publication = self.server.publication if ready else None
                live = livemap.snapshot() if self.server.live else None
                news = None if self.server.loading else livemap.overlay(publication, live, MAPS[self.path])
                body, mime = json.dumps(dict(live=live, news=news), ensure_ascii=False).encode(), "application/json"
        elif self.path in ("/icons.png", "/icons.json") and (sheet := icons.sheet()):
            body, mime = sheet[self.path.endswith("json")], "application/json" if self.path.endswith("json") else "image/png"
        elif self.path in ("/orders.png", "/orders.json") and (sheet := icons.orders()):
            body, mime = sheet[self.path.endswith("json")], "application/json" if self.path.endswith("json") else "image/png"
        elif self.path in FILES:
            name, mime = FILES[self.path]
            body = (ROOT / name).read_bytes()
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def main(*, editor_factory=None, default_folder=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--window", type=int, default=300, help="Seconds of game time per news window")
    parser.add_argument("--loss-credits", type=int, default=incidents.LOSS_CREDITS,
                        help="Estimated ship losses in Cr needed for a sector loss report")
    parser.add_argument("--model", default=os.getenv("GALNET_OLLAMA_MODEL", ""), help="Optional local Ollama model")
    parser.add_argument("--editor", choices=("off", *editor_cli.LABELS), help="Override editor.txt for this session")
    parser.add_argument("--db", type=Path, default=(default_folder or data_folder()) / "galnet.sqlite3")
    parser.add_argument("--game-handle", type=int, help=argparse.SUPPRESS)
    parser.add_argument("--instance-handle", type=int, help=argparse.SUPPRESS)
    parser.add_argument("--port", type=int, default=os.getenv("GALNET_PORT", "8474"))
    parser.add_argument("--lan", action="store_true", help="Let phones and other computers on your network read GalNet News")
    parser.add_argument("--profile", type=Path, help="X4 profile folder when more than one profile exists")
    parser.add_argument("--no-history", action="store_true", help="Skip public news from X4 saves")
    parser.add_argument("--no-live", action="store_true", help="Skip live game feeds and save imports for replay tests")
    parser.add_argument("--debug", action="store_true", help="Log how long each part of the companion takes")
    args = parser.parse_args()
    if editor_factory and (args.model or args.editor):
        parser.error("Choose either the front-page editor or a local model, not both.")
    if args.window < 1:
        parser.error("--window must be positive")
    if args.loss_credits < 1:
        parser.error("--loss-credits must be positive")
    if not 1 <= args.port <= 65535:
        parser.error("Invalid port")
    if (args.game_handle is None) != (args.instance_handle is None):
        parser.error("Incomplete bridge handles")
    if args.game_handle is not None:
        # The kernel releases the instance reservation only when this process
        # exits. Neither handle should reach any subsequent child process.
        for handle in (args.game_handle, args.instance_handle):
            os.set_handle_inheritable(handle, False)
    level = logging.DEBUG if args.debug else logging.INFO
    if getattr(sys, "frozen", False):
        data_folder().mkdir(parents=True, exist_ok=True)
        logging.basicConfig(level=level, format="%(asctime)s %(message)s",
                            handlers=[RotatingFileHandler(data_folder() / "companion.log", maxBytes=256*1024,
                                                          backupCount=1, encoding="utf-8")])
    elif args.debug:
        logging.basicConfig(level=level, format="%(asctime)s %(message)s")
    logging.debug("Debug logging on")
    if not editor_factory:
        provider = editor_cli.selected(args.db.parent, args.editor)
        if args.editor == "off":
            args.model = ""
        if provider != "off":
            if args.model:
                logging.warning("Two editors configured. Using procedural news until only one is enabled.")
                args.model = ""
            elif cli := editor_cli.executable(provider):
                def editor_factory(path):
                    return front_editor.Editor(path, selector=select_page, label=editor_cli.LABELS[provider],
                        identity=editor_cli.identity(provider), generate=lambda *a: editor_cli.generate(provider, cli, *a))
            else:
                logging.warning("%s executable not found. Using procedural news.", editor_cli.LABELS[provider])
    try:
        check_game(args.game_handle)
        with ExitStack() as stack:
            # Only the winning listener may open, prune or upgrade the database.
            server = stack.enter_context(Companion(None, ("0.0.0.0" if args.lan else "127.0.0.1", args.port), lan=args.lan))
            server.game_handle = args.game_handle
            server.live = not args.no_live
            args.db.parent.mkdir(parents=True, exist_ok=True)
            server.desk = Newsroom(args.db, args.window, args.model, args.loss_credits)
            stack.callback(server.desk.db.close)
            if server.live and not args.no_history:
                server.history = SaveHistory(args.profile)
                stack.callback(server.history.close)
            if editor_factory:
                server.editor = stack.enter_context(editor_factory(args.db))
            if args.model:
                stop = threading.Event()
                stack.callback(stop.set)
                threading.Thread(target=rewrite.worker, args=(args.db, args.model, stop), daemon=True).start()
            editor = server.editor.label if server.editor else args.model or "procedural"
            message = f"GalNet News listening on http://localhost:{args.port}/ ({editor})"
            if args.lan:
                message += f", open to your network at http://{network_address()}:{args.port}/"
            logging.info("%s PID %s", message, os.getpid())
            if sys.stdout:
                print(message, flush=True)
            try:
                server.serve_forever()
            except (GameExited, KeyboardInterrupt):
                if server.history and server.desk.frame:
                    server.history.finish(server.desk)
                raise
    except (GameExited, KeyboardInterrupt):
        logging.info("GalNet News stopped")
    except sqlite3.Error:
        logging.exception("GalNet News cannot use its history in %s. Close X4. Check that the disk has space and that no other "
                          "program is using the file. If it still fails, move galnet.sqlite3 and the files that start "
                          "with the same name to another folder. GalNet News then starts a new history.", args.db)
        return 1
    except Exception:
        logging.exception("GalNet News server failed")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
