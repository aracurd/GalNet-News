"""Health and current action of the player's stations and ships, from the bridge's map feed. Read-only."""
import json
import re
if __package__:
    from . import livemap
else:
    import livemap

FIELDS = ("id", "size", "role", "hull", "shield", "hit", "leader", "group", "job", "docked",
          "command", "target", "action", "object", "order", "behaviour", "passing", "sector", "fleet", "name")
NUMBERS = ("hull", "shield", "hit", "group")
# X4's own wording for a pilot's command and action, text page 1011. {} takes the target.
COMMANDS = {
    "attackenemies": "Attack enemies", "attackobject": "Attack {}", "buildexpansion": "Build expansion",
    "buildship": "Build ship", "buildstation": "Build station", "buildupgrades": "Build upgrades",
    "collect": "Collect", "dockat": "Dock at {}", "freemining": "Free mining", "freetrade": "Free trading",
    "follow": "Follow {}", "escort": "Escort {}", "mining": "Gather resources in {}", "move": "Fly to {}",
    "movetozone": "Fly to {}", "patrol": "Patrol", "police": "Police", "protect": "Protect {}", "refuel": "Refuel",
    "repair": "Repair", "scan": "Scan", "support": "Support {}", "searchresources": "Search for resources",
    "searchtrades": "Search for trades", "trade": "Trade with {}", "wait": "Wait", "explore": "Explore",
    "withdrawbattle": "Withdraw from battle", "resupply": "Resupply", "recon": "Recon",
    "investigate": "Investigate", "recycle": "Recycle"}
ACTIONS = {
    "standingby": "Standing by", "calculating": "Calculating parameters", "repairingto": "Repairing {}",
    "repairchecking": "Analysing components", "scanningto": "Scanning {}",
    "searchingresources": "Searching for resources", "executingtrade": "Executing trade", "docking": "Docking",
    "undocking": "Undocking", "waitingtodock": "Waiting for free dock", "attacking": "Attacking",
    "attackingto": "Attacking {}", "flying": "Flying", "flyingto": "Flying to {}", "jumping": "Jumping",
    "searchingtrades": "Searching for trades", "waitingdrones": "Waiting for drones", "investigating": "Investigating {}",
    "building": "Building", "buildingto": "Building {}", "orderfailed": "Order failed, standing by"}


def phrase(texts, value, target):
    """The game's wording. A command from another mod keeps its own identifier."""
    value = value.rpartition(".")[2]
    text = texts.get(value, value)
    if "{}" not in text:
        return text
    return text.replace("{}", target) if target else re.sub(r"( (to|at|with|in))? {}$", "", text)


def record(line):
    parts = line.removeprefix("~¦").split("¦", len(FIELDS) - 1)
    if len(parts) != len(FIELDS):
        raise ValueError("short row")
    # A script writes null for a missing value.
    row = {k: "" if v == "null" else livemap.MARKUP.sub("", v).strip() for k, v in zip(FIELDS, parts)}
    for key in NUMBERS:
        row[key] = round(float(row[key] or 0))
    row["hull"] = min(100, max(0, row["hull"]))
    row["shield"] = min(100, row["shield"]) if row["shield"] >= 0 else None
    row["hit"] = row["hit"] if row["hit"] >= 0 else None
    row["docked"] = row["docked"].startswith("1")
    row["command"] = phrase(COMMANDS, row["command"], row.pop("target"))
    # The game shows the hourglass once a ship has arrived and only waits there.
    waits = row["command"] == "Wait" and row["action"].endswith("standingby")
    for key in ("order", "behaviour"):
        row[key] = row[key].lower()
        if waits and row[key] in ("movewait", "movetoobject", "dockandwait"):
            row[key] = "wait"
    row["passing"] = row["passing"].startswith("1")
    row["failed"] = row["action"].endswith("orderfailed")
    row["action"] = phrase(ACTIONS, row["action"], row.pop("object"))
    return row


def parse(payload):
    """The latest complete survey, or None before the first one."""
    _, found, rest = ("\n" + payload).partition("\n#own|")
    if not found:
        return None
    head, *lines = rest.partition("\n#")[0].split("\n")
    completed, short = head.split("|")
    items = []
    for line in lines:
        try:
            if line.startswith("~"):
                items.append(record(line))
        except ValueError:
            pass  # One odd row must not hide the rest.
    return dict(surveyed=float(completed), truncated=short == "1", items=items)


def body():
    copy = livemap.latest()
    result = None
    if copy:
        session, published, clock, payload = copy
        result = dict(session=session, published=published, time=clock, fleet=parse(payload))
    return json.dumps(result, ensure_ascii=False).encode()
