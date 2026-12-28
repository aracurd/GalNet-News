"""What each faction fields, builds, loses, holds and lacks. It feeds the Combat and Trade pages and the profiles.

Everything here comes from records that already follow loaded saves, so it needs no tables of its own."""
from collections import defaultdict

if __package__:
    from . import collection, economy, gamedata, industry, invasions, stations, war
    from .combat import UNKNOWN
else:
    import collection, economy, gamedata, industry, invasions, stations, war
    from combat import UNKNOWN

HOUR = 3600
SIZES = collection.SIZES
COMBAT, TRADERS = {"fight", "auxiliary"}, {"trade", "mine"}
# An earlier census must be this much older before a difference means anything.
APART = 600
# Ships move while they are counted, so a shorter record shows more noise than change.
LONG_ENOUGH = 2 * HOUR
# Surveys and stock samples are five minutes apart. A longer silence means that at least one is missing.
SILENCE = 600
# Smaller gaps are not worth a trip, and there are hundreds of them.
MIN_NEED = 100_000
# Which parts each page needs besides the figures by faction.
PARTS = {"strength": ("fleet", "fleetTrend"), "wars": ("wars",), "territory": ("changes",),
         "economies": ("gaps", "gapsByOwner", "resources", "factories", "market"),
         "supply": ("needs", "shortTrend", "resources", "factories", "market"), "balance": ("market",),
         "profit": ("profit",),
         "profile": ("wars", "changes", "fleetTrend", "shortTrend"), "factions": ()}


def sales(db, sources, ranges):
    """Value delivered goods at the same average prices on both sides of each trade."""
    prices = gamedata.DATA.get("averagePrices", {})
    pairs = defaultdict(lambda: [0, 0, 0])
    windows = {}
    end = until = sources[0][1]
    first, gap = None, False
    # Extend each window backwards so a delivery is read only once across
    # all four ranges. Each parent run stops at its own save boundary.
    for hours in sorted(ranges):
        start = end - hours * HOUR
        for run, cutoff in sources:
            stop = min(cutoff, until)
            if stop <= start:
                continue
            gap |= db.execute("SELECT 1 FROM trade_gap WHERE run=? AND time>? AND time<=? LIMIT 1",
                              (run, start, stop)).fetchone() is not None
            # Original payments remain intact. Even orders with no reported
            # payment can be valued from the units and ware already recorded.
            for seller, buyer, ware, n, units, earliest in db.execute("""
                    SELECT seller, buyer, ware, count(*), sum(units), min(time) FROM trade_sale
                    WHERE run=? AND time>? AND time<=? GROUP BY seller,buyer,ware""", (run, start, stop)):
                row = pairs[seller, buyer]
                price = prices.get(ware)
                if price:
                    row[0] += n
                    row[1] += units * price
                else:
                    row[2] += n
                first = earliest if first is None else min(earliest, first)
        windows[hours] = dict(first=first, through=end, gap=gap,
                              pairs=[[seller, buyer, *values] for (seller, buyer), values in sorted(pairs.items())])
        until = start
    return windows


def _docked(places):
    """Whether the sweep also counted ships inside carriers and stations."""
    return bool(places) and all(place.get("docked") for place in places.values())


def _fleet(survey):
    """Combat ships by sector and owner, and each faction's total with its trade fleet."""
    sectors, totals = {}, defaultdict(lambda: dict(combat=[0, 0, 0, 0], traders=0))
    for place in survey["data"].values():
        for group, n in place["counts"].items():
            owner, size, role = group.split("/")
            if role in COMBAT:
                i = SIZES.index(size)
                totals[owner]["combat"][i] += n
                local = sectors.setdefault(place["name"], {}).setdefault(owner, [0, 0, 0, 0])
                local[i] += n
            elif role in TRADERS:
                totals[owner]["traders"] += n
    return dict(started=survey["started"], finished=survey["finished"], sectors=sectors, totals=dict(totals), docked=_docked(survey["data"]))


def _combat(places):
    """Each faction's combat ships in one survey."""
    totals = defaultdict(int)
    for place in places.values():
        for group, n in place["counts"].items():
            owner, _, role = group.split("/")
            if role in COMBAT:
                totals[owner] += n
    return dict(totals)


def series(points, start, absent=None):
    """One time axis for all factions. None breaks the line: nobody was counted, or this faction was not known yet.
    `absent` stands for a faction that a reading left out."""
    times, rows = [], []
    for time, row in points:
        if time < start or row is None and not times:
            continue
        if row is not None and times and rows[-1] is not None and time - times[-1] > SILENCE:
            times.append(int(times[-1] + time) // 2)
            rows.append(None)
        times.append(int(time))
        rows.append(row)
    if sum(row is not None for row in rows) < 2:
        return None
    factions = sorted({f for row in rows if row for f, n in row.items() if n} - set(war.NOBODY))
    return dict(times=times, values={f: [None if row is None else row.get(f, absent) for row in rows] for f in factions})


def _changes(db, run, start, end):
    """Newest first. A sector often lies unclaimed between two owners, so remember who held it before."""
    found = []
    for sector, rows in invasions._control(db, run, end).items():
        holder = None
        for e in rows:
            before, after = e["previous"], e["current"]
            if before and before not in war.NOBODY:
                holder = before
            if e["time"] > start:
                found.append(dict(sector=sector, time=e["time"], previous=before, current=after, holder=holder))
            if after not in war.NOBODY:
                holder = after
    return sorted(found, key=lambda e: -e["time"])


def _made():
    return dict(ships=0, credits=0, combat=0, combatCredits=0)


def _power():
    # `supplied` is whether any shipyard delivered to it on record. Some factions only get ships from nowhere.
    return dict(received=_made(), built=_made(), supplied=False, sectors=0, gained=0, ceded=0,
                traders=None, combat=None, earlier=None,
                lost=dict(combat=0, combatCredits=0, combatUnpriced=0, capitals=0, civil=0, civilCredits=0, stations=0),
                short=dict(stations=0, credits=0, wares=[]), replaced=None)


def _side():
    return dict(credits=0, unpriced=0, ships=0, combat=0, combatCredits=0, combatUnpriced=0,
                capitals=0, stations=0, taken=0)


def _front():
    return dict(sides=defaultdict(_side), sectors=defaultdict(int), losses=defaultdict(lambda: defaultdict(int)))


def report(launches, losses, changes, start, since):
    """One time range. `since` is when both launches and losses were on record, for a fair replacement rate."""
    powers, pairs = defaultdict(_power), defaultdict(_front)
    fair = defaultdict(lambda: [0, 0, 0])
    for ship in launches:
        if ship["time"] <= start:
            break  # Newest first.
        military = ship["duty"] == "military"
        for faction, key in ((ship["owner"], "received"), (ship["yard"], "built")):
            made = powers[faction][key]
            made["ships"] += 1
            made["credits"] += ship["credits"]
            made["combat"] += military
            made["combatCredits"] += ship["credits"] * military
        # The selected window excludes start, but the first observation in the overlap counts.
        if military and since is not None and ship["time"] >= since:
            fair[ship["owner"]][0] += ship["credits"]
            if not ship["credits"]:
                powers[ship["owner"]]["unpricedDeliveries"] = True
    for time, owner, other, sector, asset, size, civil, credits, duty in losses:
        if time <= start:
            break
        lost, station = powers[owner]["lost"], asset != "ship"
        combat = duty == "military"
        capital = combat and size in ("l", "xl")
        if station:
            lost["stations"] += 1
        elif combat:
            lost["combat"] += 1
            lost["combatCredits"] += credits
            lost["combatUnpriced"] += not credits
            lost["capitals"] += capital
            if since is not None and time >= since:
                fair[owner][1] += credits
                fair[owner][2] += not credits
        elif civil:
            lost["civil"] += 1
            lost["civilCredits"] += credits
        if other in war.NOBODY or other == owner:
            continue
        front = pairs[(owner, other) if owner < other else (other, owner)]
        side = front["sides"][owner]
        side["credits"] += credits
        side["unpriced"] += not credits
        side["ships"] += not station
        side["stations"] += station
        side["combat"] += combat
        side["combatCredits"] += credits * combat
        side["combatUnpriced"] += combat and not credits
        side["capitals"] += capital
        if sector != UNKNOWN:
            front["sectors"][sector] += max(credits, 1)
            front["losses"][sector][owner] += credits
    recent = [e for e in changes if e["time"] > start]
    for e in recent:
        if e["previous"] and e["previous"] not in war.NOBODY:
            powers[e["previous"]]["ceded"] += 1
        if e["current"] not in war.NOBODY:
            powers[e["current"]]["gained"] += 1
            holder = e["holder"]
            if holder and holder != e["current"]:
                front = pairs[tuple(sorted((holder, e["current"])))]
                front["sides"][e["current"]]["taken"] += 1
                front["sectors"].setdefault(e["sector"], 0)
    for faction, (value, lost, unpriced) in fair.items():
        powers[faction]["replaced"] = [value, lost, unpriced]
    wars = [dict(sides={f: front["sides"][f] for f in pair},
                 sectors=sorted(front["sectors"], key=front["sectors"].get, reverse=True),
                 # In the order of the sides. The map compares sectors, not whole wars.
                 losses={sector: [lost[f] for f in pair] for sector, lost in front["losses"].items()})
            for pair, front in pairs.items()]
    wars.sort(key=lambda f: -sum(s["credits"] for s in f["sides"].values()))
    return dict(powers=powers, wars=wars, changes=recent, since=since)


class Board:
    """A census takes minutes to finish and is slow to unpack, so keep what was read from it."""

    def __init__(self):
        self.key, self.fleet, self.past, self.last, self.counts = None, None, {}, None, {}
        self.industry = industry.Industry()
        self.sales_key, self.sales = None, {}
        self.profits = stations.Board()
        self.factory_key = self.factory_reading = None

    def _census(self, db, run, end, ranges, stamp, parents):
        # A save match can arrive after the first poll, before any new census.
        key = (run, stamp, parents, tuple(ranges))
        expired = self.fleet and not end - HOUR <= self.fleet["finished"] <= end
        if key == self.key and not expired and all(
                end - hours * HOUR <= past["finished"] for hours, past in self.past.items()):
            return
        survey = next(collection.history(db, run, "fleet", end - HOUR, end), None)
        self.past = {}
        self.fleet = survey and _fleet(survey)
        # Without a recent one, the pages say how old the last one is.
        latest = survey or next(collection.history(db, run, "fleet", 0, end), None)
        self.last = latest and latest["finished"]
        for hours in ranges if survey else ():
            if hours * HOUR < LONG_ENOUGH:
                continue
            start = end - hours * HOUR
            early = [s for s in collection.history(db, run, "fleet", start, start + HOUR / 2)
                     if s["finished"] < survey["started"] - APART and _docked(s["data"]) == self.fleet["docked"]]
            if early:
                self.past[hours] = _fleet(early[-1])
        self.key = key

    def fleet_trend(self, db, run, start, end):
        """Combat ships by faction, oldest first. Only surveys that also counted docked ships can be compared."""
        if not (self.fleet and self.fleet["docked"]):
            return []
        found = {}
        # Reach back past the visible range, or two full hours of surveys would never fit into a range of two hours.
        for key in collection.surveys(db, run, start - SILENCE, end):
            if key in self.counts:
                found[key] = self.counts[key]
            else:
                places = collection.survey(db, key[1], key[0])
                found[key] = _combat(places) if places and _docked(places) else None
        self.counts = found
        points = [(time, count) for (time, _), count in found.items()]
        times = [time for time, count in points if count is not None]
        return points if times and times[-1] - times[0] >= LONG_ENOUGH else []

    @staticmethod
    def short_trend(desk, start, end, open_now):
        """Shortages by station operator, up to the same total that the pages show now."""
        points = economy.operator_history(desk.db, desk.run, start, end)
        if desk.stock_ready and not (points and points[-1][0] >= end):
            known = next((row for _, row in reversed(points) if row is not None), {})
            points.append((end, {**dict.fromkeys(known, 0), **open_now}))
        return points

    def read(self, desk, ranges, risks, market=True):
        db, run, frame = desk.db, desk.run, desk.frame
        end, start = frame["time"], frame["time"] - max(ranges) * HOUR
        sources = list(collection.sources(db, run, end))
        # Trade windows refresh once per game minute. A load can restore the
        # parent cutoffs after the first read, even in the same minute.
        key = run, tuple(sources[1:]), tuple(ranges), int(end // 60)
        if market and key != self.sales_key:
            self.sales = sales(db, sources, ranges)
            self.sales_key = key
        self._census(db, run, end, ranges, (frame.get("collection") or {}).get("fleetTime"), sources[1:])
        launches = [dict(time=s["time"], owner=s["owner"], yard=s["yard"], credits=s["credits"], duty=gamedata.duty(s["model"]))
                    for s in collection.history(db, run, "ship_launch", start, end)]
        launches.sort(key=lambda s: -s["time"])
        losses = db.execute("""SELECT time, owner, other, sector, asset, size, civil, credits, duty FROM war_log
                               WHERE run=? AND time>? AND time<=? ORDER BY time DESC""", (run, start, end)).fetchall()
        firsts = [db.execute("SELECT min(time) FROM ship_launch WHERE run=? AND time<=?", source).fetchone()[0]
                  for source in sources]
        launched = min((t for t in firsts if t is not None), default=None)
        logged = db.execute("SELECT min(time) FROM war_log WHERE run=? AND time<=?", (run, end)).fetchone()[0]
        changes = _changes(db, run, start, end)
        shortages, places = economy.shortages(db, run, end), defaultdict(dict)
        resources = self.industry.read(desk, ranges, shortages, sources)
        factories = getattr(desk, "factories", None)
        key = run, (frame.get("collection") or {}).get("factoryTime")
        if key != self.factory_key:
            self.factory_key, self.factory_reading = key, None
            if key[1] is not None:
                reading = next(collection.history(db, run, "factories", key[1], end), None)
                if reading:
                    self.factory_reading = dict(time=reading["finished"], run=run,
                                                owners=reading["data"], source="survey")
        if self.factory_reading:
            factories = self.factory_reading
        short = defaultdict(lambda: dict(stations=set(), wares=defaultdict(int)))
        demand = defaultdict(lambda: [0, 0])
        for e in shortages:
            amount = demand[e["owner"], e["other"], e["name"]]
            amount[0] += 1
            amount[1] += e["credits"]
            owner = short[e["owner"]]
            owner["stations"].add(e["code"])
            owner["wares"][e["name"]] += e["credits"]
            # The channel follows the station operator, even in another faction's territory.
            for channel in ("", e["owner"]):
                place = places[channel].setdefault(e["sector"], [0, set()])
                place[0] += e["credits"]
                place[1].add(e["code"])
        by_owner = {channel: {sector: [credits, len(codes)] for sector, (credits, codes) in sectors.items()}
                    for channel, sectors in places.items()}
        gaps = by_owner.pop("", {})
        stock = [[*key, *values] for key, values in demand.items()]
        fleets = self.fleet_trend(db, run, start, end)
        shorts = self.short_trend(desk, start, end, {owner: sum(row["wares"].values()) for owner, row in short.items()})
        supplied = {s["owner"] for s in launches}
        held = defaultdict(int)
        for owner in desk.owners.values():
            if owner not in war.NOBODY:
                held[owner] += 1
        found, earned = {}, self.profits.read(db, sources, ranges)
        for hours in ranges:
            begin = end - hours * HOUR
            since = max(begin, launched, logged) if launched is not None and logged is not None else None
            result = found[hours] = report(launches, losses, changes, begin, since)
            powers, fleet, past = result["powers"], self.fleet, self.past.get(hours)
            for faction, n in held.items():
                powers[faction]["sectors"] = n
            for faction, row in short.items():
                wares = sorted(row["wares"].items(), key=lambda x: (-x[1], x[0]))
                powers[faction]["short"] = dict(stations=len(row["stations"]), credits=sum(row["wares"].values()), wares=wares[:3])
            if fleet:
                for faction, total in fleet["totals"].items():
                    powers[faction].update(total)
                for power in powers.values():
                    # A complete survey that missed a faction is a reading of zero.
                    power["combat"], power["traders"] = power["combat"] or [0, 0, 0, 0], power["traders"] or 0
                if past:
                    for faction, power in powers.items():
                        power["earlier"] = sum(past["totals"].get(faction, {"combat": (0,)})["combat"])
            for faction in war.NOBODY:
                powers.pop(faction, None)
            for faction, power in powers.items():
                power["supplied"] = faction in supplied
            danger, dead = risks[hours]["traffic"], defaultdict(int)
            for group in risks[hours]["groups"]:
                dead[group["sector"]] += group["count"]
            needs = [dict(id=e["other"], ware=e["name"], station=e.get("stationName") or e["code"], code=e["code"],
                          sector=e["sector"], owner=e["owner"], units=e["uncovered"], credits=e["credits"], time=e["time"],
                          risk=danger["sectors"].get(e["sector"], {}).get("rating"), lost=dead[e["sector"]])
                     for e in shortages if e["credits"] >= MIN_NEED]
            personal = risks[hours].get("personal") or {}
            market_data = dict(stock=stock, sales=self.sales[hours]) if market else None
            result["profit"] = dict(earned[hours], names=desk.collector.stations.names)
            result.update(powers=dict(powers), needs=needs, gaps=gaps, gapsByOwner=by_owner, rated=danger["ready"], market=market_data,
                          resources=resources[hours], factories=factories if factories and factories["run"] == run else None,
                          foes=personal.get("foes") or {}, standings=personal.get("stamp"),
                          fleet=fleet and {k: fleet[k] for k in ("started", "finished", "sectors", "docked")},
                          surveyed=fleet and fleet["finished"], lastSurvey=self.last, compared=past and past["finished"],
                          fleetTrend=series(fleets, begin, 0) if hours * HOUR >= LONG_ENOUGH else None,
                          shortTrend=series(shorts, begin))
        return found


def view(result, page, faction=None):
    """Only the open page's parts leave the server."""
    drop = {part for parts in PARTS.values() for part in parts} - set(PARTS[page])
    shown = dict({key: value for key, value in result.items() if key not in drop}, page=page)
    for part in ("fleetTrend", "shortTrend") if faction else ():
        trend = shown.get(part)
        shown[part] = trend and dict(trend, values={f: v for f, v in trend["values"].items() if f == faction})
    return shown


def parties(item):
    """Every faction a report is about, including those without a news channel."""
    facts = item.get("facts") or {}
    found = set(item.get("channels") or ())
    for key in ("byOwner", "lossesByOwner", "shipsDestroyedByOwner", "sides"):
        found.update(facts.get(key) or ())
    for key in ("factions", "operators", "parties"):
        found.update(facts.get(key) or ())
    return found | {facts.get(key) for key in ("owner", "attacker", "victim", "previous", "current")} - {None}


def stories(pool, faction, start, end, limit=12):
    """The latest reports about one faction. A briefing goes to every channel but is about none of them."""
    return [dict({k: i[k] for k in ("id", "title", "time", "tag", "channels")}, location=i.get("location"),
                 facts={k: v for k, v in (i.get("facts") or {}).items() if k in ("stations", "credits")}
                 | ({"public": {"title": i["facts"]["public"]["title"]}} if (i.get("facts") or {}).get("public") else {}))
            for i in pool if start <= i["time"] <= end and i["tag"] != "Briefing" and faction in parties(i)][:limit]
