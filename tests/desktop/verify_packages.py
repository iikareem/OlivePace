"""Check local x64 fallback packages against the staged app without launching them."""
import argparse
from hashlib import file_digest, sha256
import io
import json
import mmap
from pathlib import Path
import struct
import tarfile
import zlib

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "artifacts/desktop"
VERSION = json.loads((ROOT / "desktop/electron/package.json").read_text(encoding="utf-8"))["version"]
LINUX = OUT / "linux/linux-unpacked"


def digest(file):
    return file_digest(file, "sha256").digest()


def inventory(root):
    result = {}
    for path in root.rglob("*"):
        if path.is_file():
            with path.open("rb") as handle:
                result[path.relative_to(root).as_posix()] = digest(handle)
    assert "resources/app.asar" in result, "Missing application bundle"
    return result


def windows():
    expected = inventory(OUT / "win-unpacked")
    path = OUT / f"OlivePace-{VERSION}-win-x64.exe"
    # The custom NSIS script uses independent, non-solid deflate records.
    with path.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        start = data.find(b"\xef\xbe\xad\xdeNullsoftInst") - 4
        assert data[:2] == b"MZ" and start >= 512 and start % 512 == 0, "Missing NSIS header"
        header_size, length = struct.unpack_from("<II", data, start + 20)
        assert start + length == len(data), "Truncated installer"
        assert zlib.crc32(memoryview(data)[512:-4]) == struct.unpack_from("<I", data, len(data)-4)[0], "NSIS CRC"
        offset = start + 28
        records = set()
        while offset < len(data) - 4:
            size = struct.unpack_from("<I", data, offset)[0]
            offset += 4
            end = offset + (size & 0x7fffffff)
            decoder = zlib.decompressobj(-15) if size >> 31 else None
            result, count = sha256(), 0
            for begin in range(offset, end, 262144):
                piece = data[begin:min(begin + 262144, end)]
                raw = decoder.decompress(piece) if decoder else piece
                result.update(raw)
                count += len(raw)
            assert not decoder or decoder.eof, "Incomplete installer record"
            assert records or count == header_size, "Invalid installer metadata"
            records.add(result.digest())
            offset = end
        assert offset == len(data) - 4, "Incorrect record length"
    assert set(expected.values()) <= records, "Installer missing staged files"
    print(f"PASS  NSIS CRC and {len(expected)} staged Windows files")


def deb():
    expected = inventory(LINUX)
    path = OUT / f"OlivePace-{VERSION}-linux-x64.deb"
    with path.open("rb") as file:
        assert file.read(8) == b"!<arch>\n"
        for name in ("debian-binary", "control.tar.gz", "data.tar.gz"):
            header = file.read(60)
            assert header[:16].strip().rstrip(b"/").decode() == name and header[58:] == b"`\n"
            length = int(header[48:58])
            end = file.tell() + length
            if name == "debian-binary":
                assert file.read(length) == b"2.0\n"
            elif name == "control.tar.gz":
                with tarfile.open(fileobj=io.BytesIO(file.read(length))) as tar:
                    text = tar.extractfile("./control").read().decode()
                    assert f"Version: {VERSION}\n" in text and "Architecture: amd64\n" in text
            else:
                flags = set()
                with tarfile.open(fileobj=file, mode="r|gz") as tar:
                    for entry in tar:
                        assert not entry.name.startswith("/") and ".." not in entry.name.split("/")
                        if entry.issym():
                            assert entry.name == "./usr/bin/olivepace" and entry.linkname == "../../opt/OlivePace/olivepace"
                            flags.add("link")
                        elif entry.isfile() and entry.name.startswith("./opt/OlivePace/"):
                            key = entry.name.removeprefix("./opt/OlivePace/")
                            assert digest(tar.extractfile(entry)) == expected[key], key
                            if key in {"olivepace", "chrome_crashpad_handler", "chrome-sandbox"}:
                                assert entry.mode == 0o755
                            flags.add(key)
                        elif entry.name == "./usr/share/applications/olivepace.desktop":
                            assert b"Exec=olivepace\n" in tar.extractfile(entry).read()
                            flags.add("launcher")
                assert flags == {"link", "launcher", *expected}, "Missing Debian records"
            file.seek(end + length % 2)
        assert not file.read(1), "Unexpected data after Debian payload"
    print(f"PASS  Debian package, launcher and {len(expected)} staged Linux files")


def appimage():
    from PySquashfsImage import SquashFsImage
    expected = inventory(LINUX)
    path = OUT / f"OlivePace-{VERSION}-linux-x64.AppImage"
    with path.open("rb") as file:
        header = file.read(64)
        assert header[:6] == b"\x7fELF\x02\x01" and header[8:11] == b"AI\x02"
        end = struct.unpack_from("<Q", header, 40)[0]
        size, count = struct.unpack_from("<HH", header, 58)
        offset = end + size * count
        file.seek(offset)
        assert file.read(4) == b"hsqs", "Expected SquashFS after ELF sections"
    with SquashFsImage.from_file(str(path), offset=offset) as image:
        for name, wanted in expected.items():
            node = image.select(name)
            if name in {"olivepace", "chrome_crashpad_handler", "chrome-sandbox"}:
                assert node.mode & 0o7777 == 0o755
            actual = sha256()
            for data in image.iter_file(node.inode):
                actual.update(data)
            assert actual.digest() == wanted, name
        script = image.select("AppRun")
        assert script.mode & 0o7777 == 0o755 and b"/olivepace" in image.read_file(script.inode)
        for entry in ["olivepace.desktop", ".DirIcon", "olivepace.png"]:
            assert image.select(entry).size > 0
    print(f"PASS  AppImage runtime, launcher and {len(expected)} staged Linux files")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("BLOCKED  Enable Python assertions for package verification")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("targets", nargs="*")
    for target in parser.parse_args().targets or ["windows", "deb", "appimage"]:
        try:
            {"windows": windows, "deb": deb, "appimage": appimage}[target]()
        except ImportError:
            raise SystemExit(f"BLOCKED  {target} requires PySquashfsImage")
        except Exception as error:
            raise SystemExit(f"FAIL  {target} {type(error).__name__} {str(error)[:110]}")
