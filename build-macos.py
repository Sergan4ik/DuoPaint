"""Build the offline Mac ZIP from a clean npm ci. No personal data is packaged."""
from pathlib import Path
import hashlib
import json
import struct
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
DIST = ROOT / 'dist'
CACHE = DIST / 'cache'
VERSION = 'v22.24.0'
# https://nodejs.org/dist/v22.24.0/SHASUMS256.txt
RUNTIMES = {
    'arm64': ('3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b', 0x0100000c),
    'x64': ('c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741', 0x01000007),
}


def put(bundle, name, data, executable=False):
    entry = zipfile.ZipInfo('DuoPaint/' + name)
    entry.create_system = 3
    entry.external_attr = (0o100755 if executable else 0o100644) << 16
    bundle.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=5)


def runtime(bundle, arch):
    digest, cpu = RUNTIMES[arch]
    base = f'node-{VERSION}-darwin-{arch}'
    path = CACHE / (base + '.tar.gz')
    if not path.exists():
        url = f'https://nodejs.org/dist/{VERSION}/{path.name}'
        with urllib.request.urlopen(url, timeout=90) as response:
            payload = response.read()
        if hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError(f'Unexpected checksum for {path.name}')
        path.write_bytes(payload)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Unexpected checksum for {path.name}')
    with tarfile.open(path, 'r:gz') as archive:
        binary = archive.extractfile(base + '/bin/node').read()
        if struct.unpack_from('<II', binary) != (0xfeedfacf, cpu):
            raise ValueError(f'Unexpected architecture for {arch}')
        put(bundle, 'app/runtime/node-' + arch, binary, True)
        put(bundle, 'app/runtime/LICENSE-' + arch, archive.extractfile(base + '/LICENSE').read())


def dependencies(bundle):
    # Runtime libraries only. Skip npm bins, Playwright, test files and unused assets.
    modules = ROOT / 'node_modules'
    versions = json.loads((ROOT / 'package-lock.json').read_text())['packages']
    for name in ['ws', 'pngjs', 'dijkstrajs', 'qrcode', 'lucide-static', '@fontsource-variable/dm-sans']:
        folder = modules / name
        meta = json.loads((folder / 'package.json').read_text(encoding='utf-8'))
        if meta['version'] != versions['node_modules/' + name]['version']:
            raise ValueError('Run npm ci to restore locked dependencies')
        files = [folder / 'package.json'] + [p for p in folder.iterdir() if p.name.lower().startswith('license')]
        if name == 'lucide-static':
            files.extend(folder / 'icons' / (i + '.svg') for i in json.loads((ROOT / 'icons.json').read_text()))
        elif name == '@fontsource-variable/dm-sans':
            files.append(folder / 'files' / 'dm-sans-latin-wght-normal.woff2')
        else:
            files.extend(folder.glob('*.js'))
            files.extend(folder.glob('*.mjs'))
            files.extend((folder / 'lib').rglob('*.js'))
        for p in sorted(files):
            put(bundle, 'app/' + p.relative_to(ROOT).as_posix(), p.read_bytes())


def build():
    CACHE.mkdir(parents=True, exist_ok=True)
    artifact = DIST / 'DuoPaint-macOS.zip'
    temp = artifact.with_suffix('.tmp')
    with zipfile.ZipFile(temp, 'w') as bundle:
        for name in ['Start DuoPaint.command', 'Stop DuoPaint.command', 'mac-launch.sh']:
            prefix = 'app/' if name.endswith('.sh') else ''
            put(bundle, prefix + name, (ROOT / name).read_bytes().replace(b'\r\n', b'\n'), True)
        put(bundle, 'README.md', (ROOT / 'README.md').read_bytes())
        for name in ['launch.js', 'storage.js', 'server.js', 'admission.js', 'icons.json',
                     'capture.js', 'clipboard-mac.js', 'public/history.js', 'public/history.css', 'public/workspace.css',
                     'public/index.html', 'public/app.js', 'public/renderer.js', 'public/selection.js', 'public/style.css',
                     'public/objects.js', 'public/participants.js', 'public/participants.css']:
            put(bundle, 'app/' + name, (ROOT / name).read_bytes())
        dependencies(bundle)
        for arch in RUNTIMES:
            runtime(bundle, arch)
    with zipfile.ZipFile(temp) as bundle:
        if bundle.testzip() is not None:
            raise ValueError('Bad ZIP checksum')
    temp.replace(artifact)
    print(artifact, artifact.stat().st_size, 'bytes')


if __name__ == '__main__':
    build()
