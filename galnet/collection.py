"""Bounded 1.11 surveys, independent of the news and combat replay queue."""
import json
import re
import struct
import zlib

if __package__:
    from . import stations
else:
    import stations

SLOTS, STRIDE = 2048, 1024
HEADER = struct.Struct("<IIdQ40s")
SIZES = ("s", "m", "l", "xl")
ROLES = ("fight", "trade", "mine", "build", "salvage", "auxiliary", "other")
PHASES = ("prepare_for_invasion", "beachhead", "retreat", "handoff")
DAY = 86400
STATES = stations.LINES


def add_line(owners, owner, new_site, product, state, missing, count=1):
    row = owners.setdefault(owner, dict(sites=0, products={}))
    row["sites"] += new_site
    entry = row["products"].setdefault(product, dict(counts=[0]*len(STATES), missing={}))
    entry["counts"][STATES.index(state)] += count
    if state == "wait":
        for ware in missing:
            entry["missing"][ware] = entry["missing"].get(ware, 0) + count


def setup(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS collection_history (
            run TEXT, kind TEXT, bucket INTEGER, started REAL, finished REAL, payload BLOB,
            PRIMARY KEY(run,kind,bucket));
        CREATE TABLE IF NOT EXISTS invasion_survey (
            run TEXT, time REAL, sector TEXT, priority INTEGER, counts TEXT,
            PRIMARY KEY(run,time,sector));
        CREATE TABLE IF NOT EXISTS ship_launch (
            run TEXT, time REAL, code TEXT, owner TEXT, yard TEXT, size TEXT, credits INTEGER,
            model TEXT, sector TEXT, PRIMARY KEY(run,code));
        CREATE INDEX IF NOT EXISTS launch_time ON ship_launch(run,time);
        CREATE TABLE IF NOT EXISTS trade_sale (
            run TEXT, time REAL, seller TEXT, buyer TEXT, credits REAL, units INTEGER, ware TEXT);
        CREATE INDEX IF NOT EXISTS trade_sale_time ON trade_sale(run,time);
        CREATE TABLE IF NOT EXISTS trade_gap (run TEXT, time REAL, PRIMARY KEY(run,time));
        CREATE TABLE IF NOT EXISTS collection_saves (fingerprint TEXT PRIMARY KEY, ranges TEXT);
        CREATE TABLE IF NOT EXISTS collection_parents (run TEXT PRIMARY KEY, ranges TEXT);
    """)
    stations.setup(db)


def sources(db, run, end):
    """Each earlier run stops at its own load boundary, including when it has no measurements."""
    yield run, end
    row = db.execute("SELECT ranges FROM collection_parents WHERE run=?", (run,)).fetchone()
    if row:
        for parent, cutoff in json.loads(row[0]):
            yield parent, min(end, cutoff)


def _unpack(blob):
    """Earlier test builds could see every sector but fail to group any hulls. Those surveys hold nothing."""
    data = json.loads(zlib.decompress(blob))
    return data if len(data) < 2 or any(s["counts"] for s in data.values()) else None


def surveys(db, run, start, end):
    """When each fleet survey ended and the run that made it, oldest first. Unpacking them is left to the caller."""
    return sorted((finished, source) for source, cutoff in sources(db, run, end) for finished, in db.execute(
        "SELECT finished FROM collection_history WHERE run=? AND kind='fleet' AND finished BETWEEN ? AND ?", (source, start, cutoff)))


def survey(db, run, finished):
    row = db.execute("SELECT payload FROM collection_history WHERE run=? AND kind='fleet' AND finished=?", (run, finished)).fetchone()
    return row and _unpack(row[0])


def history(db, run, kind, start, end):
    """Newest first. Never use a partially recorded interval from after a save."""
    for source, cutoff in sources(db, run, end):
        if cutoff < start:
            break
        if kind in ("fleet", "forces", "resources", "factories"):
            for first, last, blob in db.execute("""SELECT started,finished,payload FROM collection_history
                    WHERE run=? AND kind=? AND finished BETWEEN ? AND ? ORDER BY bucket DESC""",
                    (source, kind, start, cutoff)):
                data = _unpack(blob) if kind == "fleet" else json.loads(zlib.decompress(blob))
                if data is not None:
                    yield dict(started=first, finished=last, data=data)
        elif kind == "ship_launch":
            for row in db.execute("SELECT * FROM ship_launch WHERE run=? AND time BETWEEN ? AND ? ORDER BY time DESC",
                                  (source, start, cutoff)):
                yield dict(row)
        else:
            raise ValueError("unknown collection")


def remember(db, run, fingerprint, stamp):
    # Store boundaries only. Never copy launch or census histories into saves.
    ranges = [r for r in sources(db, run, stamp) if r[1] >= stamp - 7 * DAY][:500]
    db.execute("INSERT OR IGNORE INTO collection_saves VALUES(?,?)", (fingerprint, json.dumps(ranges)))


def restore(db, run, fingerprint, stamp):
    return db.execute("""INSERT OR IGNORE INTO collection_parents
        SELECT ?, ranges FROM collection_saves JOIN save_editions USING(fingerprint)
        WHERE fingerprint=? AND game_time=? AND json_extract(ranges,'$[0][0]')!=?""",
        (run, fingerprint, stamp, run)).rowcount > 0


def prune(db, run):
    # Hard row limits also cover abandoned timelines. Never reuse another run's samples.
    db.execute("DELETE FROM collection_saves WHERE fingerprint NOT IN (SELECT fingerprint FROM save_editions)")
    for table, limit, clock, age in (("collection_history", 6000, "finished", DAY),
                                     ("invasion_survey", 4096, "time", DAY),
                                     ("ship_launch", 150000, "time", 7 * DAY),
                                     ("trade_sale", 150000, "time", DAY),
                     ("own_trade", 150000, "time", DAY),
                     ("own_watch", 6000, "time", DAY),
                                     ("trade_gap", 6000, "time", DAY)):
        if run:
            db.execute(f"DELETE FROM {table} WHERE run=? AND {clock}<(SELECT max({clock}) FROM {table} WHERE run=?) - ?",
                       (run, run, age))
        db.execute(f"DELETE FROM {table} WHERE rowid <= (SELECT rowid FROM {table} ORDER BY rowid DESC LIMIT 1 OFFSET ?)",
                   (limit,))


def valid(header):
    return (isinstance(header, dict) and header.get("available") is True and
            type(header.get("through")) is int and 0 <= header["through"] < 2**63)


def read(page, session, after, through, clock):
    """Yield a gap for overwritten, torn, foreign or malformed slots, never partial data."""
    for seq in range(max(after + 1, through - SLOTS + 1), through + 1):
        off = ((seq - 1) % SLOTS) * STRIDE
        rev, length, stamp, number, tag = HEADER.unpack_from(page, off)
        if (not rev or rev & 1 or number != seq or not 0 < length <= STRIDE - HEADER.size
                or not 0 <= stamp <= clock or tag.rstrip(b"\0") != session.encode()):
            yield None
            continue
        try:
            message = page[off + HEADER.size:off + HEADER.size + length].decode()
        except UnicodeDecodeError:
            yield None
            continue
        yield (stamp, message) if struct.unpack_from("<I", page, off)[0] == rev else None


def _id(text):
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,160}", text):
        raise ValueError("invalid identifier")
    return text


def _name(text):
    if not text.strip() or len(text) > 512:
        raise ValueError("invalid name")
    return text


def _number(text, optional=False):
    n = float(text)
    if optional and n == -1:
        return None
    if not 0 <= n < 2**53:
        raise ValueError("invalid measurement")
    return n


def _count(text, limit=1_000_000):
    n = _number(text)
    if not n.is_integer() or n > limit:
        raise ValueError("invalid count")
    return int(n)


def _store(db, run, kind, start, end, rows):
    interval = 300 if kind == "fleet" else 60
    data = zlib.compress(json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode(), 1)
    # Preserve both sides of a load boundary and any explicit gaps, even
    # when two surveys finished in the same five-minute period.
    bucket = int(end // interval) * interval
    if kind == "resources":
        bucket = round(end * 1000)
    elif kind == "factories":
        bucket = 0  # Only the latest factory snapshot is used.
    db.execute("INSERT OR REPLACE INTO collection_history VALUES(?,?,?,?,?,?)",
               (run, kind, bucket, start, end, data))


class Collector:
    """Keep only work in progress in memory. Restarting mid-scan waits for a full pass."""
    def __init__(self, track_products=False):
        self.track_products = track_products
        self.stations = stations.Readings()
        self.reset()

    def reset(self):
        self.fleet = self.forces = None
        self.stations.drop()
        self.resources = None
        self.factories = None
        self.lines = {}
        self.completed = None
        self.sites = set()
        self.local = None
        self.docked = False
        self.remaining = 0

    def consume(self, db, run, frame, previous, rows, targets=()):
        info = frame["collection"] = {k: frame["collection"][k] for k in ("available", "through")}
        old = previous.get("collection", {}) if previous else {}
        if not valid(old):
            old = {}
            self.reset()
        for field in ("fleetTime", "fleetShips", "fleetSectors", "forceTime", "attacks", "defences", "localTime",
                      "resourceTime", "factoryTime"):
            if field in old:
                info[field] = old[field]
        for field in ("launches", "missed", "invalid"):
            info[field] = old.get(field, 0)
        skipped = info["through"] - old.get("through", 0) - len(rows)
        if skipped:
            self.reset()
            db.execute("INSERT OR IGNORE INTO trade_gap VALUES(?,?)", (run, frame["time"]))
            if "resourceTime" in old or frame.get("resourceFeed") == "on":
                self._resource(db, run, info, next((row[0] for row in rows if row), frame["time"]), "gap")
            info["missed"] = old.get("missed", 0) + max(0, skipped)
        for index, row in enumerate(rows):
            if row is None:
                self.reset()
                db.execute("INSERT OR IGNORE INTO trade_gap VALUES(?,?)", (run, frame["time"]))
                if ("resourceTime" in info or frame.get("resourceFeed") == "on") and (index == 0 or rows[index-1]):
                    stamp = next((r[0] for r in rows[index+1:] if r), frame["time"])
                    self._resource(db, run, info, stamp, "gap")
                info["missed"] = info.get("missed", 0) + 1
                continue
            stamp, message = row
            try:
                self._record(db, run, info, stamp, message, targets)
            except (ValueError, OverflowError):
                if message.startswith("resource|"):
                    self._resource(db, run, info, stamp, "gap")
                elif message.startswith("factory|own|"):
                    self.stations.drop()
                elif message.startswith("factory|trade|"):
                    db.execute("INSERT OR IGNORE INTO trade_gap VALUES(?,?)", (run, stamp))
                elif message.startswith("factory|"):
                    self.factories = None
                    self.completed = None
                elif message.startswith("sale|"):
                    db.execute("INSERT OR IGNORE INTO trade_gap VALUES(?,?)", (run, stamp))
                else:
                    self.reset()
                info["invalid"] = info.get("invalid", 0) + 1

    def _record(self, db, run, info, stamp, message, targets):
        kind, _, data = message.partition("|")
        if kind == "resource":
            self._resource(db, run, info, stamp, data)
        elif kind == "factory" and data.startswith("own|"):
            if data.startswith("own|begin|"):
                stations.watch(db, run, stamp)
            self.stations.read(run, stamp, data[4:])
        elif kind == "factory" and data.startswith("trade|"):
            stations.trade(db, run, stamp, data[6:])
        elif kind == "factory":
            self._factory(db, run, info, stamp, data)
        elif kind == "sale":
            seller, buyer, value, units, ware = data.split("|")
            credits = _number(value)
            units = _count(units, 2**31 - 1)
            if not units:
                raise ValueError("empty trade")
            if seller != buyer and not {seller, buyer}.intersection(("unknown", "ownerless")):
                # The collection sequence distinguishes two identical orders
                # completed on the same tick. Keep exact times for save cutoffs.
                db.execute("INSERT INTO trade_sale VALUES(?,?,?,?,?,?,?)",
                           (run, stamp, _id(seller), _id(buyer), credits, units, _id(ware)))
        elif kind == "launch":
            code, owner, yard, size, credits, model, sector = data.split("|", 6)
            if size not in SIZES:
                raise ValueError("unknown hull class")
            result = db.execute("INSERT OR IGNORE INTO ship_launch VALUES(?,?,?,?,?,?,?,?,?)",
                (run, stamp, _id(code), _id(owner), _id(yard), size, int(_number(credits)), _id(model), _name(sector)))
            info["launches"] = info.get("launches", 0) + result.rowcount
        elif kind == "census":
            self.local = None
            # Since 1.15 a sweep also finds docked ships and says so. Earlier counts are lower and cannot be compared.
            total, _, scope = data.partition("|")
            self.expected, self.docked = _count(total, 4096), scope == "docked"
            self.fleet = {} if self.expected else None
            self.fleet_start, self.remaining, self.total = stamp, 0, 0
        elif kind in ("priority", "sector", "fleet"):
            # Each header and its groups are emitted together by the MD script.
            # Priority packets never enter the galaxy census, even mid-sweep.
            if kind != "fleet":
                macro, groups, name = data.split("|", 2)
                priority = kind == "priority"
                if self.remaining or not priority and self.fleet is not None and macro in self.fleet:
                    raise ValueError("incomplete or repeated sector")
                self.remaining = _count(groups, 4096)
                self.local = dict(name=_name(name), time=stamp, counts={}, **(dict(docked=True) if self.docked else {}))
                self.macro, self.priority = _id(macro), priority
            else:
                if self.local is None:
                    return  # Restart or sequence gap in the middle of a packet.
                owner, size, role, n = data.split("|")
                key = f"{_id(owner)}/{size}/{role}"
                counts = self.local["counts"]
                if not self.remaining or size not in SIZES or role not in ROLES or key in counts:
                    raise ValueError("bad fleet group")
                counts[key] = _count(n)
                self.remaining -= 1
            if self.remaining:
                return
            row, self.local = self.local, None
            if self.priority or row["name"] in targets:
                db.execute("INSERT OR REPLACE INTO invasion_survey VALUES(?,?,?,?,?)",
                           (run, row["time"], row["name"], int(self.priority), json.dumps(row["counts"])))
                info["localTime"] = row["time"]
            if self.priority or self.fleet is None:
                return
            self.fleet[self.macro] = row
            self.total += sum(row["counts"].values())
            if len(self.fleet) == self.expected:
                if self.expected > 1 and not self.total:
                    raise ValueError("no ship counts across the galaxy")
                _store(db, run, "fleet", self.fleet_start, stamp, self.fleet)
                info.update(fleetTime=stamp, fleetSectors=self.expected, fleetShips=self.total)
                self.fleet = None
        elif message == "forces|begin":
            self.forces = {"attacks": [], "defences": []}
            self.force_start = stamp
        elif message == "forces|end":
            if self.forces is not None:
                _store(db, run, "forces", self.force_start, stamp, self.forces)
                info.update(forceTime=stamp, attacks=len(self.forces["attacks"]), defences=len(self.forces["defences"]))
                self.forces = None
        elif kind in ("attack", "defend"):
            if self.forces is None:
                return
            if sum(map(len, self.forces.values())) >= 2048:
                raise ValueError("oversized survey")
            if kind == "attack":
                faction, phase, ships, strength, ready, desired, minimum, sector = data.split("|", 7)
                if phase not in PHASES:
                    raise ValueError("unknown phase")
                self.forces["attacks"].append(dict(faction=_id(faction), sector=_name(sector), phase=phase,
                    ships=_count(ships), strength=_number(strength, True), ready=_number(ready, True),
                    desired=_number(desired, True), minimum=_number(minimum, True), time=stamp))
            else:
                faction, against, ships, strength, desired, sector = data.split("|", 5)
                self.forces["defences"].append(dict(faction=_id(faction), against=_id(against),
                    sector=_name(sector), ships=_count(ships), strength=_number(strength, True),
                    desired=_number(desired, True), time=stamp))
        else:
            raise ValueError("unrecognized observation")

    def _factory(self, db, run, info, stamp, data):
        if data == "begin":
            self.factories, self.sites, self.factory_start = {}, set(), stamp
            self.lines = {}
        elif data == "gap":
            self.factories = None
            self.completed = None
        elif self.factories is None:
            return
        elif data == "end":
            self.completed = (run, stamp, self.lines) if self.factories and self.track_products else None
            if self.factories:
                _store(db, run, "factories", self.factory_start, stamp, self.factories)
                info["factoryTime"] = stamp
            self.factories = None
        else:
            code, owner, product, state, count, inputs = data.split("|")
            count = _count(count, 100000)
            if not count or len(self.sites) > 50000:
                raise ValueError("invalid factory count")
            if owner in ("unknown", "ownerless"):
                return
            site = _id(code)
            missing = sorted({_id(ware) for ware in inputs.split(",") if ware})
            add_line(self.factories, _id(owner), site not in self.sites, _id(product), state, missing, count)
            self.sites.add(site)
            if self.track_products and state == "run":
                self.lines.setdefault((owner, site), {})[product] = stamp

    def production(self, run, facts, cutoff):
        """Freeze only matching observations at publication. A code can be reused after a loss."""
        if not self.completed:
            return []
        source, finished, lines = self.completed
        if source != run or finished > cutoff:
            return []
        return [dict(code=site["code"], product=product, time=stamp)
                for site in facts.get("openings", ())
                for product, stamp in lines.get((facts["owner"], site["code"]), {}).items()
                if site["time"] <= stamp <= finished]

    def _resource(self, db, run, info, stamp, data):
        """Only publish complete, bounded operator totals. A torn scan is never zero usage."""
        fields = data.split("|")
        if fields[0] == "begin":
            # Version 3 adds Scrap Metal after the gases. Older surveys have
            # only seven inputs. Their final rate is still energy generation.
            if len(fields) < 2 or len(fields) != {"1": 9, "2": 9, "3": 10}.get(fields[1]):
                raise ValueError("unknown resource format")
            self.resource_start = stamp
            self.resources = dict(version=int(fields[1]), volumes=[_count(s) for s in fields[2:]], owners={})
        elif fields == ["gap"]:
            self.resources = None
            _store(db, run, "resources", stamp, stamp, {})
            info["resourceTime"] = stamp
        elif self.resources is None:
            return  # Attached after the start or lost a ring slot.
        elif fields[0] == "row":
            owners = self.resources["owners"]
            per_owner = self.resources["version"] >= 2
            end = 3 + len(self.resources["volumes"]) + 1  # operator fields, inputs, generation
            if len(fields) != end + int(per_owner) or len(owners) >= 512 or fields[1] in owners:
                raise ValueError("invalid operator row")
            stations = _count(fields[2], 8192)
            if not stations:
                raise ValueError("empty operator")
            owners[_id(fields[1])] = dict(stations=stations, values=[_number(v) for v in fields[3:end]],
                                          skipped=_count(fields[end]) if per_owner else 0)
        elif fields[0] == "end":
            _, size, count, skipped = fields
            owners = self.resources["owners"]
            if (not owners or len(owners) != _count(size) or stamp < self.resource_start
                    or sum(x["stations"] for x in owners.values()) != _count(count)
                    or sum(x["skipped"] for x in owners.values()) > _count(skipped)):
                raise ValueError("incomplete resource survey")
            self.resources.update(skipped=_count(skipped), stations=_count(count))
            _store(db, run, "resources", self.resource_start, stamp, self.resources)
            self.resources = None
            info["resourceTime"] = stamp
        else:
            raise ValueError("unknown resource record")
