"""Live map contents from the GalNet bridge, or from the separate map mod before 1.13. Read-only, and independent of the news desk."""
import json
import math
import mmap
import re
import struct
import time

CHANNEL = r"Local\X4Mods.GalNet.Map.v1"
CAPACITY, HEADER = 1 << 20, 64
TEXT = {"body", "notes", "original", "thread"}
FRESH = 10  # Seconds without a heartbeat before the game counts as gone.
# X4 writes colors and icons into some names.
MARKUP = re.compile(r"\x1b(?:\[[^\]\s]*\]|#[0-9A-Fa-f]{8}#|[A-Za-z])")
SHIP = ("id", "size", "role", "owner", "sector", "x", "y", "leader", "docked", "name")
STATION = ("id", "kind", "owner", "sector", "x", "y", "name")


def read_page(page):
    """Copy one consistent payload, or None while the game is writing or gone."""
    revision, length, published, clock = struct.unpack_from("<IIQd", page)
    if not revision or revision % 2 or length > CAPACITY - HEADER:
        return None
    if abs(time.time() * 1000 - published) >= FRESH * 1000:
        return None
    session, payload = bytes(page[24:HEADER]), bytes(page[HEADER:HEADER + length])
    if struct.unpack_from("<I", page)[0] != revision:
        return None
    return session.rstrip(b"\0").decode("ascii", "replace"), published, clock, payload.decode("utf-8", "replace")


def km(text):
    # The game sends units of 100 m and may write a whole number as 12, 12.0 or 1.2e+01.
    return round(float(text) / 10, 1)


def record(line, fields):
    parts = line.split("|", len(fields) - 1)
    if len(parts) != len(fields):
        raise ValueError("short row")
    row = dict(zip(fields, parts))
    row["x"], row["y"] = km(row["x"]), km(row["y"])
    row["sector"] = row["sector"].lower()
    row["name"] = MARKUP.sub("", row["name"]).strip()
    # The type token also carries allegiance, ship yaw and the icon. Early map mods sent the type alone.
    field = "role" if fields == SHIP else "kind"
    if field in row and ":" in row[field]:
        row[field], _, appearance = row[field].partition(":")
        # Stations add their product group and whether they are a faction headquarters.
        keys = ("stance", "yaw", "icon") if field == "role" else ("stance", "icon", "group", "hq")
        details = dict(zip(keys, appearance.split(":")))
        row["stance"], yaw = details["stance"], details.get("yaw")
        for key in ("icon", "group"):
            if details.get(key, "null") not in ("null", ""):  # A script writes null for a missing value.
                row[key] = details[key]
        if details.get("hq") == "1":
            row["hq"] = True
        if yaw:
            try:
                degrees = float(yaw)
                if math.isfinite(degrees):
                    row["heading"] = math.radians(degrees % 360)
            except ValueError:
                pass  # The page can infer a course from successive positions.
    return row


def parse(payload):
    found, surveyed, cut = {}, {}, []
    rows = None
    for line in payload.split("\n"):
        if line.startswith("#"):
            name, completed, short = line[1:].split("|")
            rows = found[name] = []
            surveyed[name] = float(completed)
            if short == "1":
                cut.append(name)
        elif line and rows is not None:
            rows.append(line)

    def table(name, fields):
        result = []
        for line in found.get(name, ()):
            try:
                result.append(record(line, fields))
            except ValueError:
                pass  # One odd row must not hide the rest of the map.
        return result

    ships = {}
    # A ship can change hands between the two sections. The player's list is the newer claim.
    for name in ("contacts", "own"):
        for ship in table(name, SHIP):
            ship["docked"] = ship["docked"].startswith("1")
            ships[ship["id"]] = ship
    places = [line.split("|") for line in found.get("space", ())]
    gates = []
    for place in places:
        if place[0] == "g" and len(place) == 4:
            try:
                gates.append([place[1].lower(), km(place[2]), km(place[3])])
            except ValueError:
                pass
    player = table("player", ("sector", "x", "y", "id", "name"))
    metrics = found.get("metrics")
    return dict(loaded=surveyed.pop("metrics", None), performance=json.loads(metrics[0]) if metrics else {},
                player=player[0] if player else None, ships=list(ships.values()), stations=table("stations", STATION),
                sectors=[p[1].lower() for p in places if p[0] == "s" and len(p) == 2], gates=gates,
                surveyed=surveyed, truncated=cut)


def latest():
    """One consistent copy of the whole feed, or None without a running game."""
    try:
        with mmap.mmap(-1, CAPACITY, tagname=CHANNEL, access=mmap.ACCESS_READ) as page:
            for _ in range(3):
                copy = read_page(page)
                if copy:
                    return copy
    except (OSError, ValueError, struct.error):
        pass
    return None


def snapshot():
    copy = latest()
    if not copy:
        return None
    session, published, clock, payload = copy
    return dict(parse(payload), session=session, published=published, time=clock)


def body():
    return json.dumps(snapshot(), ensure_ascii=False).encode()


def overlay(publication, live, hours=2):
    """Use one immutable newsroom edition. Before 1.13 the map came from a DLL of its own,
    which stamped its own session ID, so compare only the process and the load times.
    Without the game there is nothing to mix it up with, so the last edition stays, marked as old."""
    if not publication:
        return None
    frame, pool, _ = publication
    stale = frame["stale"] or abs(time.time() * 1000 - frame["published"]) >= FRESH * 1000
    if live is not None:
        if stale:
            return None
        started = live.get("loaded")
        if (not started or frame["published"] < started or frame["time"] > live["time"]
                or frame["session"].partition("-")[0] != live["session"].partition("-")[0]):
            return None
    now = frame["time"]
    # Do not send the full incident stream, war ledger or a copy of the census to the map.
    return dict(session=frame["session"], run=frame["run"], time=now, sector=frame["sector"],
                ship=frame["ship"], owners=frame["owners"], plans=frame["plans"], stale=stale, hours=hours,
                # The map lists headlines only. Their text can be long over eight hours.
                news=[{k: v for k, v in item.items() if k not in TEXT}
                      for item in pool if now - hours * 3600 <= item["time"] <= now])
