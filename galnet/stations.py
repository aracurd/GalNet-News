"""The player's own stations: what each one makes, lacks and builds, and what its trade earns.

galnet_stations.xml sends one station at a time in small rows. Only a complete reading replaces the last one."""
import json
import re

if __package__:
    from . import gamedata, livemap
else:
    import gamedata, livemap

HOUR = 3600
SETTLED = 600  # Seconds of recorded trade before a profit per hour means anything.
COLUMNS = 8
RECENT = 2  # Hours that the profit on a station's own page covers.
LINES = ("run", "wait", "full", "paused", "other")
STATES = ("built", "now", "plan")
LIMIT = 1000  # Rows of one kind in one reading. A larger count means a broken feed.


def setup(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS own_trade (
            run TEXT, time REAL, seller TEXT, buyer TEXT, sold INTEGER, bought INTEGER, build INTEGER,
            credits REAL, units INTEGER, value REAL, ware TEXT);
        CREATE INDEX IF NOT EXISTS own_trade_time ON own_trade(run,time);
        CREATE TABLE IF NOT EXISTS own_watch (run TEXT PRIMARY KEY, time REAL);
    """)


def _number(text):
    """A script writes null for a missing value."""
    n = 0 if text == "null" else float(text)
    if not abs(n) < 2**53:
        raise ValueError("invalid measurement")
    return n


def _count(text):
    return max(0, round(_number(text)))


def _id(text):
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,160}", text):
        raise ValueError("invalid identifier")
    return text


def _ids(text):
    return [_id(part) for part in text.split(",") if part]


def _name(text):
    return livemap.MARKUP.sub("", text).strip()


def _rows(data, fields):
    return [row.split("|", fields - 1) for row in data.split("¦") if row]


class Readings:
    """The latest complete reading of each station, in memory only. The next round replaces it anyway."""
    def __init__(self):
        self.run, self.latest, self.names = None, {}, {}
        self.version = 0
        self.drop()

    def drop(self):
        """Forget the unfinished reading, because one of its rows is missing."""
        self.open = None

    def read(self, run, stamp, data):
        if run != self.run:
            self.__init__()
            self.run = run
        kind, _, data = data.partition("|")
        if kind == "begin":
            self.open = dict(code=_id(data), time=stamp, lines=[], wares=[], build=None)
            return
        code, _, data = data.partition("|")
        found = self.open
        if not found or found["code"] != code:
            return  # Joined in the middle of a station.
        if kind == "head":
            workers, needed, free, capacity, money, name = data.split("|", 5)
            found.update(workers=_count(workers), needed=_count(needed), free=_count(free), capacity=_count(capacity),
                         money=round(_number(money)), name=_name(name))
        elif kind == "line":
            makes, state, count, missing, uses = data.split("|")
            if state not in LINES:
                raise ValueError("unknown state")
            found["lines"].append(dict(makes=_ids(makes), state=state, count=_count(count), missing=_ids(missing), uses=_ids(uses)))
        elif kind == "ware":
            # The game reserves a product for pickup and a resource for delivery. Only a delivery is on the way.
            found["wares"] += [dict(id=_id(id), stock=_count(stock), target=_count(target), incoming=0 if made == "1" else _count(incoming),
                                    made=made == "1", price=_number(price), name=_name(name))
                               for id, stock, target, incoming, made, price, name in _rows(data, 7)]
        elif kind == "site":
            wait, progress, money, wanted, placed, builder = data.split("|", 5)
            found["build"] = dict(wait=wait, progress=min(100, _count(progress)), money=round(_number(money)),
                                  wanted=round(_number(wanted)), placed=placed == "1", builder=_name(builder), parts=[], needs=[])
        elif kind == "part" and found["build"]:
            for count, state, name in _rows(data, 3):
                if state not in STATES:
                    raise ValueError("unknown state")
                found["build"]["parts"].append(dict(state=state, count=_count(count), name=_name(name)))
        elif kind == "need" and found["build"]:
            found["build"]["needs"] += [dict(id=_id(id), total=_count(total), missing=_count(missing), stock=_count(stock),
                                             incoming=_count(incoming), name=_name(name))
                                        for id, total, missing, stock, incoming, name in _rows(data, 6)]
        elif kind == "end":
            self.drop()
            if "name" in found:
                self.latest[code] = found
                self.names[code] = found["name"]
                self.version += 1
        else:
            raise ValueError("unrecognized station row")
        if max(len(found["lines"]), len(found["wares"])) > LIMIT:
            raise ValueError("oversized reading")


def watch(db, run, stamp):
    """Marks when the recording of the player's trades began. A quiet hour must not look like a missing one."""
    db.execute("INSERT OR IGNORE INTO own_watch VALUES(?,?)", (run, stamp))


def trade(db, run, stamp, data):
    seller, buyer, sold, bought, build, credits, units, price, ware = data.split("|")
    sold, bought = sold == "player", bought == "player"
    units, price, credits = _count(units), _number(price), _number(credits)
    if not (sold or bought) or not units or credits < 0 or price < 0:
        raise ValueError("invalid trade")
    watch(db, run, stamp)
    # A ship that loads or unloads at its own station only moves the station's wares. Building material is the exception.
    if sold and bought and seller == buyer and build != "1":
        return
    db.execute("INSERT INTO own_trade VALUES(?,?,?,?,?,?,?,?,?,?,?)",
               (run, stamp, seller and _id(seller), buyer and _id(buyer), sold, bought, build == "1",
                credits, units, units * price, _id(ware)))


def _account():
    return dict(sales=0, purchases=0, supplied=0, building=0, sold={}, bought={})


def _add(table, ware, credits):
    table[ware] = table.get(ware, 0) + credits


def profits(db, sources, ranges):
    """What the player's trade earned in each range. Trade between the player's own stations earns nothing.
    The sources are the current run and the earlier ones it continues, each with its last moment."""
    run, end = sources[0]
    # A run counts only until its own save. The next one continues from there.
    starts = [row[0] for source, cutoff in sources
              if (row := db.execute("SELECT time FROM own_watch WHERE run=? AND time<=?", (source, cutoff)).fetchone())]
    rows, ships, until = [], [], end
    for source, cutoff in sources:
        stop, start = min(cutoff, until), end - max(ranges) * HOUR
        if stop <= start:
            continue
        rows += db.execute("SELECT * FROM own_trade WHERE run=? AND time>? AND time<=?", (source, start, stop)).fetchall()
        ships += db.execute("""SELECT time, credits FROM ship_launch
                               WHERE run=? AND owner='player' AND yard!='player' AND time>? AND time<=?""", (source, start, stop)).fetchall()
        until = min(until, stop)
    # Losses of earlier runs are copied into the current one.
    lost = db.execute("SELECT time, credits FROM war_log WHERE run=? AND owner='player' AND asset='ship' AND time>? AND time<=?",
                      (run, end - max(ranges) * HOUR, end)).fetchall()
    labels = gamedata.DATA.get("wareNames", {})
    result = {}
    for hours in ranges:
        begin, step = end - hours * HOUR, hours * HOUR / COLUMNS
        total, sites, columns = _account(), {}, [[0, 0] for _ in range(COLUMNS)]
        for row in rows:
            if row["time"] <= begin:
                continue
            credits, ware = row["credits"], labels.get(row["ware"], row["ware"])
            seller = sites.setdefault(row["seller"], _account()) if row["sold"] else None
            buyer = sites.setdefault(row["buyer"], _account()) if row["bought"] else None
            column = columns[min(COLUMNS - 1, int((row["time"] - begin) // step))]
            if seller and buyer:
                if not row["build"]:
                    seller["supplied"] += row["value"]
            elif seller:
                column[0] += credits
                for account in (total, seller):
                    account["sales"] += credits
                    _add(account["sold"], ware, credits)
            elif row["build"]:
                for account in (total, buyer):
                    account["building"] += credits
            else:
                column[1] += credits
                for account in (total, buyer):
                    account["purchases"] += credits
                    _add(account["bought"], ware, credits)
        covered = end - max(begin, min(starts)) if starts else 0
        for account in (total, *sites.values()):
            gain = account["sales"] - account["purchases"]
            account["profit"] = gain
            account["rate"] = gain * HOUR / covered if covered >= SETTLED else None
            for side in ("sold", "bought"):
                account[side] = sorted(account[side].items(), key=lambda x: (-x[1], x[0]))
        bought, gone = ([r["credits"] or 0 for r in found if r["time"] > begin] for found in (ships, lost))
        result[hours] = dict(total, covered=covered, columns=columns, begin=begin, step=step, sites=sites,
                             ships=dict(count=len(bought), credits=sum(bought)), lost=dict(count=len(gone), credits=sum(gone)))
    return result


class Board:
    """Recalculates once per game minute. A load can restore the parent runs within the same minute."""
    def __init__(self):
        self.key = self.found = None

    def read(self, db, sources, ranges):
        (run, end), *parents = sources
        key = run, tuple(ranges), int(end // 60), tuple(parents)
        if key != self.key:
            self.key, self.found = key, profits(db, sources, ranges)
        return self.found


def page(readings, profit):
    """Everything the station pages show, as one immutable answer."""
    empty = dict(_account(), profit=0, rate=0 if profit["covered"] >= SETTLED else None, sold=[], bought=[])
    return json.dumps(dict(covered=profit["covered"], hours=RECENT, stations={
        code: dict(reading, profit=profit["sites"].get(code, empty)) for code, reading in readings.latest.items()
    }), ensure_ascii=False).encode()
