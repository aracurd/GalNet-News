import gc
import http.client
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zlib
from unittest.mock import patch
import server


class StartupTests(unittest.TestCase):
    def test_replay_does_not_mix_in_the_running_game_or_import_saves(self):
        def one_sample(app):
            self.assertFalse(app.live)
            self.assertIsNone(app.history)
            app.service_actions()
        with tempfile.TemporaryDirectory() as folder:
            args = ["server.py", "--db", str(Path(folder) / "test.db"), "--no-live", "--port", "8496"]
            with patch("sys.argv", args), patch.object(server, "snapshot") as live, \
                    patch.object(server.Companion, "serve_forever", one_sample):
                self.assertEqual(server.main(), 0)
                live.assert_not_called()

    def test_bundled_app_finds_its_folder_without_localappdata(self):
        with patch.object(sys, "frozen", True, create=True):
            with patch.dict(os.environ, LOCALAPPDATA=r"C:\Users\Zoë Ø\AppData\Local"):
                self.assertEqual(server.data_folder(), Path(r"C:\Users\Zoë Ø\AppData\Local\GalNet"))
            for value in (None, "", "relative"):
                with patch.dict(os.environ):
                    os.environ.pop("LOCALAPPDATA", None)
                    if value is not None:
                        os.environ["LOCALAPPDATA"] = value
                    folder = server.data_folder()
                self.assertTrue(folder.is_absolute() and folder.name == "GalNet" and folder.parent.is_dir(), folder)

    def test_damaged_history_stays_and_the_log_says_what_to_do(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "galnet.sqlite3"
            path.write_bytes(b"not a database" * 100)
            with patch("sys.argv", ["server.py", "--db", str(path), "--port", "8496", "--no-history"]), \
                    self.assertLogs(level="ERROR") as log:
                self.assertEqual(server.main(), 1)
            self.assertIn("starts a new history", log.output[0])
            self.assertEqual(path.read_bytes(), b"not a database" * 100)
            log.records.clear()
            gc.collect()  # The traceback kept the file open.


class AccessTests(unittest.TestCase):
    """127.0.0.2 stands in for the network address, so Windows never asks about its firewall."""

    def ask(self, host, lan, client=None):
        with server.Companion(server.Newsroom(":memory:"), ("127.0.0.2", 0), lan=lan) as app:
            self.addCleanup(app.desk.db.close)
            with patch.object(app, "service_actions"):
                threading.Thread(target=app.serve_forever, kwargs=dict(poll_interval=.01), daemon=True).start()
                try:
                    with (patch.object(server.ipaddress, "ip_address", return_value=server.ipaddress.ip_address(client))
                          if client else patch.object(server, "ROOT", server.ROOT)):
                        page = http.client.HTTPConnection("127.0.0.2", app.server_port, timeout=5)
                        self.addCleanup(page.close)
                        page.request("GET", "/", headers={"Host": f"{host}:{app.server_port}"})
                        return page.getresponse().status
                finally:
                    app.shutdown()

    def test_a_companion_that_never_saw_a_game_says_so(self):
        desk = server.Newsroom(":memory:")
        self.addCleanup(desk.db.close)
        with server.Companion(desk, ("127.0.0.1", 0)) as app, patch.object(server, "snapshot", return_value=None):
            app.service_actions()
            self.assertEqual(json.loads(app.body), {"waiting": "game"})
            with patch.object(app, "service_actions"), patch.object(app, "wake", return_value=False):
                threading.Thread(target=app.serve_forever, kwargs=dict(poll_interval=.01), daemon=True).start()
                page = http.client.HTTPConnection("127.0.0.1", app.server_port, timeout=5)
                self.addCleanup(page.close)
                page.request("GET", "/snapshot?hours=2&view=front&channel=&page=wars")
                self.assertEqual(json.loads(page.getresponse().read()), {"waiting": "game"})
                app.shutdown()
            # With a saved game the first edition is only a moment away.
            desk.frame = {"time": 60}
            self.assertEqual(app.body, b"null")

    def test_only_this_pc_by_default(self):
        self.assertEqual([self.ask(host, False) for host in ("localhost", "127.0.0.1", "127.0.0.2")], [200, 200, 403])

    def test_network_access_needs_the_address_of_this_pc(self):
        self.assertEqual([self.ask(host, True) for host in ("127.0.0.2", "localhost", "evil.example", "192.168.1.9")],
                         [200, 200, 403, 403])

    def test_the_internet_stays_out(self):
        clients = {"192.168.1.20": 200, "10.0.0.5": 200, "100.90.1.2": 200, "8.8.8.8": 403}
        self.assertEqual({c: self.ask("127.0.0.2", True, c) for c in clients}, clients)
        for client in ("8.8.8.8", "192.168.1.20"):
            self.assertEqual([self.ask(host, True, client) for host in ("127.0.0.1", "localhost")], [403, 403])

    def test_page_shows_the_link_only_when_open(self):
        for lan in (False, True):
            with server.Companion(None, ("127.0.0.1", 0), lan=lan) as app:
                app.publication = dict(time=60, sector="Sol"), [], {}
                with patch.object(server, "network_address", return_value="192.168.1.20"):
                    self.assertEqual(json.loads(app.body).get("lan"),
                                     f"http://192.168.1.20:{app.server_port}" if lan else None)


class ChannelTests(unittest.TestCase):
    def test_incomplete_or_stale(self):
        for revision, age in [(0, 0), (1, 0), (2, 30)]:
            raw = json.dumps({"schema": 1, "published": (time.time() - age) * 1000}).encode()
            page = struct.pack("<II", revision, len(raw)) + raw
            self.assertIsNone(server.read_frame(page))

    @patch.object(server, "CHANNEL", r"Local\X4Mods.GalNet.test")
    @patch.object(server, "COLLECTION_CHANNEL", r"Local\X4Mods.GalNet.Collection.test")
    def test_native_publisher(self):
        exe = server.ROOT.parent / "build/galnet/Release/bridge_test.exe"
        if not exe.exists():
            self.skipTest("Build the native tests first, see Data and checks in README.md")
        # The default build leaves the test programs out, so an old one could test code that is gone.
        sources = [p for p in (server.ROOT.parent / "native/galnet").iterdir() if p.name not in ("launcher_test.cpp", "companion.h")]
        self.assertGreaterEqual(exe.stat().st_mtime, max(p.stat().st_mtime for p in sources), "Build the bridge_test target")
        with subprocess.Popen([exe], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as test:
            try:
                self.assertEqual(test.stdout.readline().strip(), b"published")
                frame = server.snapshot()
                self.assertEqual(frame["ship"], "Scout")
                self.assertEqual(frame["playerOrganization"], "Orion Logistics")
                self.assertEqual(frame["sector"], "Heretic's End")
                self.assertEqual(frame["factions"], [
                    dict(id="argon", sectors=5, relations={"xenon": "W"}),
                    dict(id="xenon", sectors=5, relations={"argon": "W"})])
                self.assertEqual(frame["offers"], 2)
                self.assertEqual(frame["mission"]["id"], str(2**64 - 1))
                self.assertEqual(frame["mission"]["body"], 'Find the "ambassador".')
                desk = server.Newsroom(":memory:")
                self.addCleanup(desk.db.close)
                samples = server.collect(frame, None)
                self.assertEqual(len(samples), 19)
                self.assertTrue(desk.observe(frame, samples=samples))
                self.assertEqual(server.collect(frame, desk.frame), [])
                self.assertTrue(frame["watching"])
                self.assertEqual([e["kind"] for e in frame["incidents"]], ["hit", "loss"] + ["shortage"] * 3 + ["control", "capture", "built"])
                self.assertEqual(frame["incidents"][4]["sector"], "Tharka's Cascade XVII")
                self.assertTrue(frame["controlEvents"])
                self.assertTrue(frame["stockReadings"])
                self.assertEqual(frame["bridgeVersion"], "1.16")
                local = desk.db.execute("SELECT sector, priority, counts FROM invasion_survey").fetchone()
                self.assertEqual((local[0], local[1], json.loads(local[2])), ("Reef", 1, {"xenon/l/fight": 4}))
                stats = desk.frame["collection"]
                self.assertEqual((stats["fleetShips"], stats["fleetSectors"], stats["launches"]), (17, 2, 1))
                self.assertEqual((stats["attacks"], stats["defences"]), (1, 1))
                history = {kind: json.loads(zlib.decompress(blob)) for kind, blob in
                           desk.db.execute("SELECT kind,payload FROM collection_history")}
                self.assertEqual(frame["resourceFeed"], "on")
                self.assertEqual((stats["invalid"], stats["missed"]), (0, 0))
                self.assertEqual((stats["resourceTime"], stats["factoryTime"]), (230, 230))
                self.assertEqual(history["resources"]["owners"]["paranid"],
                                 dict(stations=1, skipped=0, values=[0,38.5,0,0,0,0,0,2250,240]))
                self.assertEqual(history["factories"]["paranid"]["products"]["refinedmetals"]["counts"],
                                 [0,0,2,0,0])
                self.assertEqual(history["fleet"]["sol_macro"]["counts"], {"argon/s/fight": 12, "teladi/m/trade": 5})
                self.assertEqual(history["fleet"]["quiet_macro"]["counts"], {})
                attack, = history["forces"]["attacks"]
                self.assertEqual((attack["strength"], attack["ready"], attack["desired"], attack["minimum"]), (96.5, 85, 135, 75))
                self.assertEqual(history["forces"]["defences"][0]["ships"], 7)
                self.assertEqual(tuple(desk.db.execute("SELECT owner,yard,size,credits FROM ship_launch").fetchone()),
                                 ("argon", "teladi", "s", 250000))
                perf = frame["performance"]
                self.assertEqual(perf["windowSeconds"], 60)
                # The second snapshot at the same game time reuses both faction rows.
                # Its own publication cost only appears on the next snapshot.
                self.assertEqual(perf["count"], 4)
                self.assertEqual(perf["session"]["count"], 4)
                self.assertEqual(perf["stages"]["snapshot"]["count"], 1)
                self.assertEqual(perf["stages"]["diplomacy"]["count"], 2)
                self.assertEqual(perf["stages"]["idle"]["count"], 1)
                self.assertNotIn("trade", perf["stages"])
                self.assertEqual(perf["stages"]["census"]["count"], 7)
                self.assertEqual(perf["stages"]["launch"]["count"], 1)
                self.assertEqual(perf["stages"]["sales"]["count"], 1)
                self.assertEqual(tuple(desk.db.execute("SELECT seller,buyer,credits,units,ware FROM trade_sale").fetchone()),
                                 ("scavenger", "argon", 4200, 300, "energycells"))
                self.assertGreaterEqual(perf["stages"]["incidents"]["count"], 8)
                self.assertEqual(desk.edition()["performance"], perf)
                for i in range(151):
                    self.assertEqual(desk.owners[f"Quiet sector {i}"], "boron")
                self.assertEqual(desk.owners["Unclaimed"], "ownerless")
                self.assertEqual(desk.owners["Player's Landing"], "player")
                self.assertEqual(desk.owners["Sector|With bar"], "argon")
                self.assertEqual(frame["sectorOwners"]["Eleventh Hour"], "argon")
                self.assertEqual(desk.owners["Eleventh Hour"], "argon")
                self.assertNotIn("sectorOwners", desk.frame)
                self.assertEqual(desk.frame["missedIncidents"], 0)
                shot, destroyed, depot, _, cleared, _, seized, launched = frame["incidents"]
                self.assertEqual((shot["purpose"], shot["crew"], shot["fleet"]), ("fight", 84, "Home Fleet | Alpha"))
                self.assertNotIn("cargo", shot)
                self.assertNotIn("crew", destroyed)
                self.assertEqual((seized["owner"], seized["other"], launched["shipClass"]), ("argon", "xenon", "ship_xl"))
                self.assertEqual(frame["plans"], [
                    dict(faction="xenon", phase="beachhead", expedition=False, reason="ready", sector="Heretic's End"),
                    dict(faction="xenon", phase="prepare_for_invasion", expedition=True, sector="Player's Landing")])
                self.assertEqual(frame["defences"], [
                    dict(faction="argon", sector="Heretic's End", against=["xenon"], ships=7),
                    dict(faction="argon", sector="Heretic's End", against=["xenon", "split"], code="DEF-001")])
                self.assertEqual(frame["scores"], {"argon": {"xenon": -30}})
                self.assertEqual(frame["assets"], {"Heretic's End": [3, 1], "Player's Landing": [2, 0]})
                self.assertEqual({p["phase"] for p in desk.plans}, {"attacking", "preparing"})
                self.assertEqual(desk.assets["Heretic's End"], [3, 1])
                self.assertEqual(shot["shipClass"], "ship_l")
                self.assertEqual(destroyed["sectorOwner"], "ownerless")
                self.assertEqual(depot["stationName"], "ARG Depot|West")
                self.assertEqual(depot["name"], "Hull Parts")
                self.assertEqual(depot["sectorOwner"], "argon")
                self.assertTrue(depot["flagged"])
                self.assertFalse(cleared["flagged"])
                self.assertEqual([e["credits"] for e in frame["incidents"][2:5]], [1463000, 627000, 0])
                raw = desk.db.execute("SELECT after_value FROM events WHERE subject='SHP-224'").fetchone()
                self.assertEqual(json.loads(raw[0])["incoming"], 1200)
                self.assertEqual(len(desk.edition()["news"]), 1)
                self.assertTrue(desk.observe(dict(frame, time=540, published=frame["published"] + 1)))
                stories = {n["tag"]: n for n in desk.edition()["news"]}
                self.assertEqual(sorted(n["tag"] for n in desk.edition()["news"]),
                                 ["Briefing", "Capture", "Construction", "Losses", "Shortage", "Territory"])
                loss, supply, survey = stories["Losses"], stories["Shortage"], stories["Briefing"]
                self.assertEqual(stories["Territory"]["title"],
                                 "Argon takes control of Eleventh Hour from Zyarth")
                self.assertEqual(stories["Territory"]["channels"], ["split", "argon"])
                self.assertEqual(supply["location"], "Tharka's Cascade XV")
                self.assertEqual(supply["facts"]["stations"], 2)
                self.assertEqual(supply["facts"]["credits"], (7_000 + 3_000) * 209)
                self.assertIn("2.05 million Cr", supply["body"])
                self.assertEqual(loss["location"], "Heretic's End")
                self.assertEqual(loss["facts"]["capitals"], 1)
                self.assertEqual(loss["facts"]["sectorOwner"], "ownerless")
                self.assertIn("capital ship", loss["title"])
                self.assertEqual([supply["facts"][k] for k in ("target", "current", "incoming", "uncovered")],
                                 [15000, 4000, 1000, 10000])
                self.assertIn("1,000", supply["body"])
                self.assertEqual(survey["facts"]["sectors"], {"argon": 5, "xenon": 5})
                self.assertEqual(loss["facts"]["credits"], 6_500_000)
                self.assertIn("Behemoth|Alpha", loss["body"])
                self.assertNotIn("incidents", desk.edition())
            finally:
                test.communicate(input=b"\n", timeout=5)
        self.assertEqual(test.returncode, 0)
        self.assertIsNone(server.snapshot())


if __name__ == "__main__":
    unittest.main()
