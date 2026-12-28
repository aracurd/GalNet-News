import json
import unittest

import collection
import stations
import strategy
import test_collection

HEAD = "factory|own|head|EEE-234|840|1000|2900|10000|12400000.0|Bright\x1b[icon] Promise | III"
BASIC = ("factory|own|begin|EEE-234", HEAD,
         "factory|own|line|EEE-234|graphene|wait|2|methane|energycells,methane",
         "factory|own|line|EEE-234|graphene|run|1||energycells,methane",
         "factory|own|ware|EEE-234|¦methane|240|12000|300|0|48.0|Methane¦graphene|420|3500|80|1|166.0|Graphene")
BUILD = ("factory|own|site|EEE-234|resources|45|3100000|5700000.5|1|Mammoth | Sentinel (BLD-118)",
         "factory|own|part|EEE-234|¦1|built|Ore Refinery¦1|now|Hull Part Production¦2|plan|Argon L Habitat",
         "factory|own|need|EEE-234|¦claytronics|400|214|186|60|Claytronics")
END = "factory|own|end|EEE-234"


def trade(seller, buyer, sold, bought, credits, ware, units=10, price=50, build=0):
    return f"factory|trade|{seller}|{buyer}|{sold}|{bought}|{build}|{credits}|{units}|{price}|{ware}"


class StationTests(unittest.TestCase):
    setUp, send = test_collection.CollectionTests.setUp, test_collection.CollectionTests.send

    def latest(self):
        return self.desk.collector.stations.latest

    def profit(self, hours=1):
        sources = list(collection.sources(self.db, self.desk.run, self.desk.frame["time"]))
        return stations.profits(self.db, sources, (hours,))[hours]

    def test_reading(self):
        self.send(50, *BASIC, *BUILD)
        self.assertFalse(self.latest())  # Not complete yet.
        self.send(51, END)
        found = self.latest()["EEE-234"]
        self.assertEqual((found["name"], found["workers"], found["money"]), ("Bright Promise | III", 840, 12400000))
        self.assertEqual(found["lines"][0], dict(makes=["graphene"], state="wait", count=2, missing=["methane"], uses=["energycells", "methane"]))
        self.assertEqual([w["made"] for w in found["wares"]], [False, True])
        self.assertEqual([w["incoming"] for w in found["wares"]], [300, 0])  # The 80 are reserved for pickup.
        self.assertEqual(found["build"]["builder"], "Mammoth | Sentinel (BLD-118)")
        self.assertEqual([p["count"] for p in found["build"]["parts"]], [1, 1, 2])
        self.assertEqual(found["build"]["needs"][0]["missing"], 214)

    def test_missing_values_and_gaps(self):
        self.send(50, "factory|own|begin|A-1", "factory|own|head|A-1|null|null|null|null|0|New site", "factory|own|end|A-1")
        self.assertEqual(self.latest()["A-1"]["workers"], 0)
        self.send(60, *BASIC)
        self.send(61, END, missed=1)  # A lost row spoils only the station it belongs to.
        self.assertEqual(list(self.latest()), ["A-1"])

    def test_bad_row_leaves_the_galaxy_survey_alone(self):
        self.send(50, "factory|begin", "factory|S-1|argon|graphene|run|2|", "factory|own|begin|EEE-234", "factory|own|line|EEE-234|graphene|odd|1||",
                  END, trade("", "", "argon", "teladi", 5, "graphene"), "factory|end")
        self.assertFalse(self.latest())
        row = self.db.execute("SELECT count(*) FROM collection_history WHERE kind='factories'").fetchone()
        self.assertEqual(row[0], 1)
        self.assertEqual(self.desk.frame["collection"]["invalid"], 2)

    def test_profit(self):
        self.send(50, "factory|own|begin|A")
        self.send(4000, trade("A", "", "player", "argon", 1000, "hullparts"),
                  trade("", "A", "teladi", "player", 300, "energycells"),
                  trade("A", "B", "player", "player", 0, "graphene", units=4, price=100),
                  trade("A", "A", "player", "player", 0, "ore"),
                  trade("", "B", "argon", "player", 5000, "claytronics", build=1),
                  trade("", "", "player", "argon", 70, "ore"))
        found = self.profit()
        self.assertEqual((found["sales"], found["purchases"], found["building"], found["profit"]), (1070, 300, 5000, 770))
        self.assertEqual(found["rate"], 770)
        a, b = found["sites"]["A"], found["sites"]["B"]
        self.assertEqual((a["profit"], a["supplied"], b["profit"], b["building"]), (700, 400, 0, 5000))
        self.assertEqual(a["sold"], [("Hull Parts", 1000)])
        self.assertEqual(found["sites"][""]["sales"], 70)
        self.assertEqual(found["columns"][-1], [1070, 300])

    def test_rate_needs_time(self):
        self.send(50, trade("A", "", "player", "argon", 1000, "hullparts"))
        self.assertEqual(self.profit()["sales"], 1000)
        self.assertIsNone(self.profit()["rate"])
        self.send(1850)
        self.assertEqual(self.profit()["covered"], 1800)
        self.assertEqual(self.profit()["rate"], 2000)

    def test_earlier_run_counts_until_its_save(self):
        self.send(100, trade("A", "", "player", "argon", 10, "ore"))
        self.send(900, trade("A", "", "player", "argon", 500, "ore"))
        parent = self.desk.run
        self.send(300, session="b")
        self.db.execute("INSERT INTO collection_parents VALUES(?,?)", (self.desk.run, json.dumps([[parent, 300]])))
        self.assertEqual(self.profit()["sales"], 10)
        self.assertEqual(self.profit()["covered"], 200)

    def test_page(self):
        self.send(50, *BASIC, END, trade("EEE-234", "", "player", "argon", 1000, "hullparts"))
        page = json.loads(stations.page(self.desk.collector.stations, self.profit(2)))
        self.assertEqual(page["stations"]["EEE-234"]["profit"]["sales"], 1000)
        self.assertIn("profit", strategy.PARTS["profit"])


if __name__ == "__main__":
    unittest.main()
