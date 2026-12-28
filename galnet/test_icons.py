import gzip
import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch
import icons
import server


def dds(body, code=b"\0" * 4, masks=(32, 0xFF0000, 0xFF00, 0xFF, 0xFF000000), side=icons.SIDE):
    head = bytearray(128)
    head[:4] = b"DDS "
    struct.pack_into("<II", head, 12, side, side)
    head[84:88] = code
    struct.pack_into("<5I", head, 88, *masks)
    return bytes(head) + body


PLAIN = dds(bytes((10, 200, 30, 128)) * icons.SIDE ** 2)


def game(folder, catalogs):
    for number, files in catalogs.items():
        listing = "".join(f"{name} {len(data)} 1 {'0' * 32}\n" for name, data in files)
        (Path(folder) / f"{number}.cat").write_text(listing, encoding="utf-8")
        (Path(folder) / f"{number}.dat").write_bytes(b"".join(data for _, data in files))


def pixels(sheet):
    size, at = struct.unpack_from(">II", sheet, 16), sheet.index(b"IDAT")
    data = zlib.decompress(sheet[at + 4:at + 4 + struct.unpack_from(">I", sheet, at - 4)[0]])
    return size, data


class IconTests(unittest.TestCase):
    def test_compressed_blocks(self):
        # Alpha runs from 255 to 0 and color from white to black. The first pixels take one step each.
        alphas = sum(code << 3 * i for i, code in enumerate((0, 1, 2, 7)))
        colors = sum(code << 2 * i for i, code in enumerate((0, 1, 2, 3)))
        block = struct.pack("<BB6sHHI", 255, 0, alphas.to_bytes(6, "little"), 0xFFFF, 0, colors)
        out = icons.decode(dds(block * (icons.SIDE // 4) ** 2, b"DXT5"))
        self.assertEqual(list(out[:8]), [255, 255, 0, 0, 170, 218, 85, 36])
        self.assertEqual(out[8:16], out[:8])

    def test_sheet_from_catalogs(self):
        ui = "assets/textures/ui/"
        newer = dds(bytes((0, 90, 0, 255)) * icons.SIDE ** 2)
        with tempfile.TemporaryDirectory() as folder:
            game(folder, {
                "01": [("libraries/a name with spaces.xml", b"text"), (ui + "map_objects/mapob_wharf.gz", gzip.compress(PLAIN)),
                       (ui + "shipicon/ship_s_fight_01.dds", PLAIN), (ui + "map_objects/mapob_odd.gz", b"\x1f\x8bbroken")],
                "02": [(ui + "map_objects/mapob_wharf.gz", newer)], "02_sig": [(ui + "map_objects/mapob_fake.gz", PLAIN)]})
            sheet, index = icons.build(folder)
        found = json.loads(index)
        self.assertEqual(found, dict(side=128, icons=dict(mapob_wharf=[0, 0], ship_s_fight_01=[128, 0])))
        size, data = pixels(sheet)
        self.assertEqual(size, (12 * 128, 128))
        self.assertEqual((list(data[1:3]), list(data[1 + 256:3 + 256])), ([90, 255], [200, 128]))

    def test_orders_with_names_from_mods(self):
        small = dds(bytes((0, 90, 0, 255)) * icons.SMALL ** 2, side=icons.SMALL)
        listed = b'<icon name="order_wait" texture="assets\\ui\\order_wait.tga" height="32"><icon name="order_Rest" texture="assets\\ui\\order_wait.tga"/>'
        with tempfile.TemporaryDirectory() as folder:
            game(folder, {"01": [("assets/textures/ui/order/order_wait.gz", gzip.compress(small)), ("libraries/icons.xml", listed)]})
            packed, loose = Path(folder) / "extensions/a", Path(folder) / "extensions/b/libraries"
            packed.mkdir(parents=True)
            loose.mkdir(parents=True)
            game(packed, {"ext_01": [("aiscripts/x.xml", b"text"), ("libraries/icons.xml", listed.replace(b"Rest", b"nap"))]})
            (loose / "icons.xml").write_bytes(b'<icon name="order_own" texture="extensions\\b\\own.tga"/><icon name="order_sit" texture="order_wait"/>')
            sheet, index = icons.build_orders(folder)
        self.assertEqual(list(pixels(sheet)[1][1:3]), [255, 90])
        self.assertEqual(json.loads(index), dict(side=32, icons=dict.fromkeys(("order_wait", "order_rest", "order_nap", "order_sit"), [0, 0])))

    def test_unreadable_game(self):
        for bad in (dds(b"", side=64), dds(b"", masks=(16, 0, 0, 0, 0)), b"\0" * 200):
            with self.assertRaises(ValueError):
                icons.decode(bad)
        with patch.object(icons, "CONFIG", Path("missing.json")), patch.object(icons, "_sheet", None):
            self.assertIsNone(icons.sheet())

    def test_server_has_the_page_files(self):
        for path in ("/icons.mjs", "/iconnames.json", "/favicon.svg", "/galnet-news.svg", "/galnet-map.svg"):
            self.assertTrue((server.ROOT / server.FILES[path][0]).is_file(), path)


if __name__ == "__main__":
    unittest.main()
