"""Cross-package an OlivePace Linux x64 stage without executing target binaries.
Use npm --prefix desktop/electron run package:linux on a native Linux host.
"""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
from urllib.request import urlopen
import shutil
import struct
import tarfile
import tempfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'artifacts/desktop'
STAGE = OUT / 'linux/linux-unpacked'
VERSION = json.loads((ROOT / 'desktop/electron/package.json').read_text('utf-8'))['version']
TARGET = OUT / f'OlivePace-{VERSION}-linux-x64'
STAMP = int(os.environ.get('SOURCE_DATE_EPOCH', (STAGE / 'resources/app.asar').stat().st_mtime))
RUNTIME = ROOT / '.olivepace/tools/sqfs/appimage-tools-runtime-20251108.tar.gz'
RUNTIME_SHA = '84021a78ee214ae6fd33a2d62a92ba25542dd10bc86bf117a9b2d0bba44e7665'
DESKTOP = b"""[Desktop Entry]
Type=Application
Name=OlivePace
Comment=Grow at your own pace.
Exec=olivepace
Icon=olivepace
Categories=Office;Utility;
Terminal=false
StartupWMClass=olivepace
"""
ICON = ROOT / 'public/icon-512.png'
ENTRY = b"""#!/bin/sh
set -eu
here="$(dirname "$(readlink -f "$0")")"
exec "$here/olivepace" "$@"
"""
EXECUTABLES = {'olivepace', 'chrome-sandbox', 'chrome_crashpad_handler', 'AppRun'}


def sources():
    result = {}
    for p in sorted(STAGE.rglob('*')):
        if p.is_symlink() or (not p.is_file() and not p.is_dir()):
            raise ValueError('Unexpected stage entry')
        if p.is_file():
            name = p.relative_to(STAGE).as_posix()
            if name.startswith('.') or name.endswith(('.key', '.pem', '.map')):
                raise ValueError('Unexpected private file')
            result[name] = p
    for name in EXECUTABLES - {'AppRun'}:
        with result[name].open('rb') as src:
            header = src.read(20)
            assert header[:6] == b'\x7fELF\x02\x01' and header[18:] == b'\x3e\x00'
    assert result['resources/app.asar'].stat().st_size > 100000
    return result


def stream(data):
    return data.open('rb') if isinstance(data, Path) else io.BytesIO(data)


def length(data):
    return data.stat().st_size if isinstance(data, Path) else len(data)


def archive(paths, file, symlink=False):
    with gzip.GzipFile(filename='', mode='wb', fileobj=file, mtime=STAMP, compresslevel=5) as gz, \
            tarfile.open(fileobj=gz, mode='w|', format=tarfile.USTAR_FORMAT) as tar:
        def entry(name, kind, mode):
            info = tarfile.TarInfo('./' + name)
            info.type, info.mode, info.mtime = kind, mode, STAMP
            info.uname = info.gname = 'root'
            return info
        dirs = {str(parent) for path in paths for parent in PurePosixPath(path).parents if str(parent) != '.'}
        if symlink:
            dirs.add('usr/bin')
        for name in sorted(dirs):
            tar.addfile(entry(name, tarfile.DIRTYPE, 0o755))
        for name, data in sorted(paths.items()):
            info = entry(name, tarfile.REGTYPE, 0o755 if name.split('/')[-1] in EXECUTABLES else 0o644)
            info.size = length(data)
            with stream(data) as src:
                tar.addfile(info, src)
        if symlink:
            info = entry('usr/bin/olivepace', tarfile.SYMTYPE, 0o777)
            info.linkname = '../../opt/OlivePace/olivepace'
            tar.addfile(info)


def deb(stage):
    paths = {'opt/OlivePace/' + k: v for k, v in stage.items()}
    paths.update({'usr/share/applications/olivepace.desktop': DESKTOP,
                  'usr/share/icons/hicolor/512x512/apps/olivepace.png': ICON})
    size = sum((length(v) + 1023) // 1024 for v in paths.values())
    control = f"""Package: olivepace
Version: {VERSION}
Section: utils
Priority: optional
Architecture: amd64
Maintainer: OlivePace contributors <zaitounish@users.noreply.github.com>
Installed-Size: {size}
Depends: libgtk-3-0 | libgtk-3-0t64, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0 | libatspi2.0-0t64, libuuid1, libsecret-1-0, libgbm1, libasound2 | libasound2t64, libx11-6, libxkbcommon0, libdrm2, libxcomposite1, libxrandr2, libxdamage1, libxfixes3, libatk-bridge2.0-0 | libatk-bridge2.0-0t64
Description: OlivePace focus timer, tasks, habits and goals
 Grow at your own pace.
"""
    dest = Path(str(TARGET) + '.deb')
    manifest = io.BytesIO()
    archive({'control': control.encode()}, manifest)
    with tempfile.TemporaryFile(dir=OUT) as payload, dest.with_suffix('.deb.tmp').open('wb') as out:
        out.write(b'!<arch>\n')
        archive(paths, payload, True)
        for name, part in [('debian-binary', io.BytesIO(b'2.0\n')), ('control.tar.gz', manifest),
                           ('data.tar.gz', payload)]:
            n = part.seek(0, 2)
            part.seek(0)
            header = f'{name + "/":16}{STAMP:<12}{0:<6}{0:<6}100644  {n:<10}`\n'.encode()
            assert len(header) == 60
            out.write(header)
            shutil.copyfileobj(part, out)
            if n % 2:
                out.write(b'\n')
    dest.with_suffix('.deb.tmp').replace(dest)
    print('BUILT', dest.name)


def squash(paths, out):
    # A small AppDir fits in one 8KiB metadata block at a 1MiB data block
    # size. Use only regular files and directories, with no fragment table.
    # Format documented at https://dr-emann.github.io/squashfs/
    block = 1 << 20
    dirs = {str(parent) for path in paths for parent in PurePosixPath(path).parents}
    seq = sorted(paths) + sorted(dirs, key=lambda d: -len(PurePosixPath(d).parts))
    ids = {name: i for i, name in enumerate(seq, 1)}
    inode, directory, offsets = bytearray(), bytearray(), {}
    out.write(b'\0' * 96)
    for path in seq:
        folder = path in dirs
        offsets[path] = len(inode)
        mode = 0o755 if folder or path in EXECUTABLES else 0o644
        inode += struct.pack('<4H2I', 1 if folder else 2, mode, 0, 0, STAMP, ids[path])
        if not folder:
            data = paths[path]
            inode += struct.pack('<4I', out.tell(), 0xffffffff, 0, length(data))
            with stream(data) as src:
                while raw := src.read(block):
                    packed = zlib.compress(raw, 5)
                    uncompressed = len(packed) >= len(raw)
                    inode += struct.pack('<I', (len(raw) | 1 << 24) if uncompressed else len(packed))
                    out.write(raw if uncompressed else packed)
            continue
        children = sorted(p for p in seq if p != '.' and str(PurePosixPath(p).parent) == path)
        start = len(directory)
        assert 0 < len(children) <= 256
        directory += struct.pack('<3I', len(children) - 1, 0, 1)
        for item in children:
            name = PurePosixPath(item).name.encode()
            directory += struct.pack('<HhHH', offsets[item], ids[item] - 1, 1 if item in dirs else 2, len(name)-1)
            directory += name
        inode += struct.pack('<IIHHI', 0, 2 + sum(c in dirs for c in children),
                             len(directory) - start + 3, start, ids[str(PurePosixPath(path).parent)])
    def metadata(data):
        if len(data) > 8192:
            raise ValueError('Use native Linux packaging for larger AppDirs')
        start = out.tell()
        out.write(struct.pack('<H', 0x8000 | len(data)))
        out.write(data)
        return start
    table = metadata(inode)
    lists = metadata(directory)
    uid = metadata(struct.pack('<I', 0))
    id_index = out.tell()
    out.write(struct.pack('<Q', uid))
    used = out.tell()
    out.write(b'\0' * (-used % 4096))
    out.seek(0)
    unused = 0xffffffffffffffff
    out.write(struct.pack('<5I6H8Q', 0x73717368, len(ids), STAMP, block, 0, 1, 20, 0x0a11,
                          1, 4, 0, offsets['.'], used, id_index, unused, table, lists, unused, unused))


def appimage(stage):
    # Pinned by electron-builder's linux toolset. No Linux code executes here.
    if RUNTIME.is_file():
        data = RUNTIME.read_bytes()
    else:
        url = ('https://github.com/electron-userland/electron-builder-binaries/'
               'releases/download/appimage%401.0.3/' + RUNTIME.name)
        with urlopen(url, timeout=90) as response:
            data = response.read(32 * 1024 * 1024)
    if hashlib.sha256(data).hexdigest() != RUNTIME_SHA:
        raise ValueError('AppImage runtime digest mismatch')
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        runtime = tar.extractfile('./runtimes/runtime-x64').read()
        assert runtime[:4] == b'\x7fELF' and runtime[8:11] == b'AI\x02'
    entries = {**stage, 'AppRun': ENTRY, 'olivepace.desktop': DESKTOP, 'olivepace.png': ICON, '.DirIcon': ICON}
    dest = Path(str(TARGET) + '.AppImage')
    with tempfile.TemporaryFile(dir=OUT) as payload:
        squash(entries, payload)
        payload.seek(0)
        with dest.with_suffix('.AppImage.tmp').open('wb') as out:
            out.write(runtime)
            shutil.copyfileobj(payload, out)
    dest.with_suffix('.AppImage.tmp').replace(dest)
    dest.chmod(0o755)
    print('BUILT', dest.name)


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Build with Python assertions enabled.')
    staged = sources()
    appimage(staged)
    deb(staged)
