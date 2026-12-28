"""X4's own map icons, decoded in memory from the player's installed game.

The artwork belongs to Egosoft, so it is never written to disk or shipped with GalNet News.
Without a readable game folder the map draws its own simple shapes instead.
"""
import gzip
import json
import re
import struct
import sys
import threading
import zlib
from pathlib import Path

CONFIG = Path(__file__).resolve().parent.parent / "config.json"
FOLDER = b"assets/textures/ui/"
ORDERS = re.compile(rb"assets/textures/ui/order/(order_\w+)()\.(?:gz|dds)", re.I)
NAMES = b"libraries/icons.xml"
WANTED = re.compile(rb"assets/textures/ui/(?:map_objects/(mapob_\w+)|shipicon/(ship_\w+))\.(?:gz|dds)", re.I)
SIDE = 128  # Every map icon is 128 pixels square.
SMALL = 32  # Order icons.
LIMIT = 1 << 20
_lock, _sheet, _orders = threading.Lock(), None, None


def entries(game, wanted=WANTED):
    """Find each icon in the game's catalogs. A .cat line is "path size time md5" and the .dat
    holds the contents in the same order. Later catalogs replace earlier files."""
    found = {}
    for catalog in sorted(p for p in Path(game).glob("*.cat") if re.fullmatch(r"\d+", p.stem)):
        listing = catalog.read_bytes()
        if FOLDER not in listing:
            continue
        offset = 0
        for line in listing.splitlines():
            name, size, _, _ = line.rsplit(b" ", 3)
            match = wanted.fullmatch(name)
            if match:
                found[(match[1] or match[2]).decode().lower()] = catalog.with_suffix(".dat"), offset, int(size)
            offset += int(size)
    return found


def dxt5(data, side=SIDE):
    """Gray and alpha of a block-compressed texture. The icons have no color of their own."""
    out = bytearray(side * side * 2)
    for block in range(side * side // 16):
        a0, a1, alphas, c0, c1, colors = struct.unpack_from("<BB6sHHI", data, block * 16)
        alphas = int.from_bytes(alphas, "little")
        if a0 > a1:
            alpha = [a0, a1, *(((7 - i) * a0 + i * a1) // 7 for i in range(1, 7))]
        else:
            alpha = [a0, a1, *(((5 - i) * a0 + i * a1) // 5 for i in range(1, 5)), 0, 255]
        # Green has the most bits, so it is the best single reading of a gray.
        g0, g1 = ((c >> 5 & 63) * 255 // 63 for c in (c0, c1))
        gray = [g0, g1, (2 * g0 + g1) // 3, (g0 + 2 * g1) // 3]
        start = (block // (side // 4) * 4 * side + block % (side // 4) * 4) * 2
        for i in range(16):
            at = start + (i // 4 * side + i % 4) * 2
            out[at], out[at + 1] = gray[colors >> 2 * i & 3], alpha[alphas >> 3 * i & 7]
    return bytes(out)


def decode(raw, side=SIDE):
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    height, width = struct.unpack_from("<II", raw, 12)
    bits, red, green, blue, alpha = struct.unpack_from("<5I", raw, 88)
    if raw[:4] != b"DDS " or (width, height) != (side, side):
        raise ValueError("unexpected texture")
    if raw[84:88] == b"DXT5":
        return dxt5(raw[128:], side)
    if (bits, red, green, blue, alpha) != (32, 0xFF0000, 0xFF00, 0xFF, 0xFF000000):
        raise ValueError("unexpected pixel format")
    out, pixels = bytearray(side * side * 2), raw[128:128 + side * side * 4]
    out[::2], out[1::2] = pixels[1::4], pixels[3::4]
    return bytes(out)


def png(width, height, rows):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    data = b"".join(b"\0" + row for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 4, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(data, 6)) + chunk(b"IEND", b""))


def build(game, columns=12, wanted=WANTED, side=SIDE, read=decode):
    icons = {}
    for name, (archive, offset, size) in sorted(entries(game, wanted).items()):
        try:
            with archive.open("rb") as file:
                file.seek(offset)
                icons[name] = read(file.read(min(size, LIMIT)))
        except (OSError, EOFError, ValueError, IndexError, struct.error, zlib.error):
            pass  # One odd texture must not hide the others.
    if not icons:
        raise ValueError("no icons in this game folder")
    stride, blank, rows = side * 2, bytes(side * 2), []
    pixels = list(icons.values())
    for first in range(0, len(pixels), columns):
        line = pixels[first:first + columns]
        for y in range(side):
            rows.append(b"".join(p[y * stride:(y + 1) * stride] for p in line) + blank * (columns - len(line)))
    index = {name: [i % columns * side, i // columns * side] for i, name in enumerate(icons)}
    return png(columns * side, len(rows), rows), json.dumps(dict(side=side, icons=index)).encode()


def order_names(game):
    """Which picture each order icon shows. Mods list their own orders here and mostly reuse the game's pictures."""
    names = {}
    for folder in (Path(game), *sorted(Path(game).glob("extensions/*"))):
        texts = []
        for catalog in sorted(folder.glob("*.cat")):
            try:
                listing = catalog.read_bytes()
                if NAMES not in listing.lower():
                    continue
                offset = 0
                for line in listing.splitlines():
                    name, size, _, _ = line.rsplit(b" ", 3)
                    if name.lower() == NAMES and int(size):
                        with catalog.with_suffix(".dat").open("rb") as file:
                            file.seek(offset)
                            texts.append(file.read(int(size)))
                    offset += int(size)
            except (OSError, ValueError):
                pass  # One odd mod must not hide the others.
        try:
            texts.append((folder / NAMES.decode()).read_bytes())
        except OSError:
            pass
        for text in texts:
            for name, picture in re.findall(rb'<icon\s+name="(order_\w+)"\s+texture="[^"]*?(\w+)(?:\.\w+)?"', text, re.I):
                names[name.decode().lower()] = picture.decode().lower()
    return names


def stencil(raw):
    """An order icon as the page masks a color with it: its black parts become clear."""
    pixels = decode(raw, SMALL)
    return bytes(v for gray, alpha in zip(pixels[::2], pixels[1::2]) for v in (255, gray * alpha // 255))


def build_orders(game):
    """The pictures of X4's orders. Their index also has every other name for the same picture."""
    picture, index = build(game, wanted=ORDERS, side=SMALL, read=stencil)
    index = json.loads(index)
    index["icons"] |= {name: index["icons"][shown] for name, shown in order_names(game).items() if shown in index["icons"]}
    return picture, json.dumps(index).encode()


def game_folder():
    if getattr(sys, "frozen", False):
        # X4 Foundations/extensions/galnet_bridge/companion/GalNet.exe
        folder = Path(sys.executable).resolve().parent
        game = folder.parent.parent.parent
        if (game / "X4.exe").is_file():
            return game
    return Path(json.loads(CONFIG.read_text(encoding="utf-8-sig"))["gamePath"])


def sheet():
    """The picture and its index, or None. Read once, on the first visit to the map."""
    global _sheet
    with _lock:
        if _sheet is None:
            try:
                _sheet = build(game_folder())
            except (OSError, ValueError, KeyError, TypeError):
                _sheet = ()
        return _sheet or None


def orders():
    """The same for the orders of ships. Read once, on the first visit to the fleet page."""
    global _orders
    with _lock:
        if _orders is None:
            try:
                _orders = build_orders(game_folder())
            except (OSError, ValueError, KeyError, TypeError):
                _orders = ()
        return _orders or None
