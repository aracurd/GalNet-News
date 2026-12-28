"""Check a staged release for what works on the build PC but not on another one, or should stay private.

Build-Release.ps1 runs this with the companion's build environment, which has PyInstaller.
"""
import getpass
import marshal
from pathlib import Path
import re
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
REQUIRED = """GalNet/galnet_bridge/README.txt GalNet/galnet_bridge/content.xml GalNet/galnet_bridge/x4native.json
GalNet/galnet_bridge/md/galnet_watch.xml GalNet/galnet_bridge/md/galnet_map.xml
GalNet/galnet_bridge/md/galnet_stations.xml
GalNet/galnet_bridge/native/galnet_bridge.dll GalNet/galnet_bridge/companion/GalNet.exe
GalNet/galnet_bridge/companion/_internal/index.html GalNet/galnet_bridge/companion/_internal/atlas.json
GalNet/galnet_bridge/companion/_internal/industry.mjs
X4Native/x4native/content.xml X4Native/x4native/ui.xml X4Native/x4native/ui/x4native.lua
X4Native/x4native/md/x4native_main.xml X4Native/x4native/native/x4native_64.dll
X4Native/x4native/native/x4native_core.dll X4Native/x4native/native/version_db/internal_functions.json""".split()
SURPLUS = re.compile(r"\.(sqlite3.*|log|pdb|lib|exp|obj|gz|test\.mjs|md)$|x4native_core_live|manual-only", re.I)


def private():
    """Words that identify this PC or its user, in the encodings that Windows programs use."""
    def git(name):
        return subprocess.run(["git", "config", name], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    email = git("user.email")
    words = {getpass.getuser(), socket.gethostname(), email, email.split("@")[0], str(ROOT), ROOT.as_posix()}
    extra = ROOT / "release/private-words.txt"
    if extra.exists():
        words |= {line for line in extra.read_text(encoding="utf-8").splitlines() if line and not line.startswith("#")}
    return [re.compile(b"|".join(re.escape(w.encode(code)) for code in ("utf-8", "utf-16-le")), re.I)
            for w in words if len(w) > 3]


def code_text(code):
    """File names and strings in compiled Python, which the program stores compressed."""
    yield code.co_filename
    for const in code.co_consts:
        if hasattr(const, "co_code"):
            yield from code_text(const)
        elif isinstance(const, str):
            yield const


def contents(path):
    data = path.read_bytes()
    yield path.name, data
    if path.name == "GalNet.exe":
        from PyInstaller.archive.readers import CArchiveReader
        archive = CArchiveReader(str(path))
        for name in archive.toc:
            if name.endswith(".pyz"):
                bundle = archive.open_embedded_archive(name)
                for module in bundle.toc:
                    if code := bundle.extract(module):
                        yield f"{path.name}: {module}", "\n".join(code_text(code)).encode()
            else:
                body = archive.extract(name)
                yield f"{path.name}: {name}", body
                try:
                    yield f"{path.name}: {name}", "\n".join(code_text(marshal.loads(body))).encode()
                except (ValueError, EOFError, TypeError, AttributeError):
                    pass


def main(stage):
    problems = [f"missing: {name}" for name in REQUIRED if not (stage / name).is_file()]
    words, files = private(), [p for p in stage.rglob("*") if p.is_file()]
    for path in files:
        name = path.relative_to(stage).as_posix()
        if SURPLUS.search(name):
            problems.append(f"does not belong in a release: {name}")
        for part, data in contents(path):
            problems += [f"private text {match[0]!r} in {name} ({part})" for word in words if (match := word.search(data))]
        if path.suffix == ".dll" and "/native/" in name and re.search(rb"MSVCP140|VCRUNTIME140", path.read_bytes(), re.I):
            problems.append(f"needs an installed C++ runtime: {name}")
    print(f"Checked {len(files)} files, {sum(p.stat().st_size for p in files) / 1e6:.1f} MB", *problems, sep="\n")
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
