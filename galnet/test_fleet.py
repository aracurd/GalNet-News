import json
import unittest
from unittest.mock import patch
import fleet
import livemap
import server


def row(*parts):
    return "~¦" + "¦".join(map(str, parts))


SHIP = row("ABC-123", "l", "fight", 68, 0, 3, "LED-001", 1, "Defence", 0, "command.attackobject", "K | 1",
           "commandaction.flyingto", "null", "Attack", "Patrol", 1, "Argon | Prime", "null", "\x1b[icon]My | ship")


class FleetTests(unittest.TestCase):
    def test_row(self):
        found = fleet.parse("#player|1|0\n#own|11.5|0\nABC-123|l|fight|player|sol|0|0||0|My | ship\n" + SHIP +
                            "\n~¦short\n#contacts|9|0\n" + SHIP)
        self.assertEqual((found["surveyed"], found["truncated"], len(found["items"])), (11.5, False, 1))
        ship = found["items"][0]
        self.assertEqual((ship["name"], ship["sector"], ship["fleet"]), ("My | ship", "Argon | Prime", ""))
        self.assertEqual((ship["hull"], ship["shield"], ship["hit"], ship["group"], ship["docked"]), (68, 0, 3, 1, False))
        self.assertEqual((ship["order"], ship["behaviour"], ship["passing"]), ("attack", "patrol", True))
        self.assertEqual((ship["command"], ship["action"], ship["failed"]), ("Attack K | 1", "Flying", False))

    def test_missing_values(self):
        ship = fleet.record(row("A", "s", "other", "1e+02", -1, -1, "", "null", "null", 1, "null", "null",
                                "commandaction.orderfailed", "null", "null", "null", "null", "S", "", "N"))
        self.assertEqual((ship["hull"], ship["shield"], ship["hit"], ship["group"]), (100, None, None, 0))
        self.assertEqual((ship["command"], ship["failed"], ship["docked"]), ("", True, True))
        self.assertIsNone(fleet.parse("#player|1|0\n"))
        self.assertEqual(fleet.phrase(fleet.COMMANDS, "command.modded", ""), "modded")
        self.assertEqual(fleet.phrase(fleet.COMMANDS, "trade", "Wharf"), "Trade with Wharf")
        for odd in ("{}{}", "{x}{}", "{:>999999999}{}"):
            self.assertTrue(fleet.phrase(fleet.COMMANDS, odd, "Wharf").endswith("Wharf"))

    def test_arrived_ship_waits(self):
        for action, shown in (("standingby", "wait"), ("flyingto", "movewait")):
            ship = fleet.record(row("A", "s", "other", 100, 100, -1, "", 0, "", 0, "command.wait", "null", "commandaction." + action,
                                    "null", "MoveWait", "Wait", 0, "S", "", "N"))
            self.assertEqual((ship["order"], ship["behaviour"], ship["passing"]), (shown, "wait", False))

    def test_map_ignores_fleet_rows(self):
        self.assertEqual(livemap.parse("#own|1|0\n" + SHIP + "\n")["ships"], [])

    def test_server(self):
        with patch.object(livemap, "latest", return_value=("one", 5, 7.0, "#own|1|0\n" + SHIP + "\n")):
            answer = json.loads(fleet.body())
        self.assertEqual((answer["time"], answer["fleet"]["items"][0]["id"]), (7.0, "ABC-123"))
        with patch.object(livemap, "latest", return_value=None):
            self.assertEqual(fleet.body(), b"null")
        for path in ("/fleet", "/fleet.mjs", "/fleet.css", "/alarm.mjs"):
            self.assertTrue((server.ROOT / server.FILES[path][0]).is_file(), path)


if __name__ == "__main__":
    unittest.main()
