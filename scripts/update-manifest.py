#!/usr/bin/env python3
"""Write release/latest.json, the file installed copies of Viva read to find a new version.

Run it once the Mac and Windows files of the same version are in release/, then upload
latest.json together with them. A computer whose files are missing is left out and gets no update.
"""
import datetime, json, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
version = json.loads((root / 'src-tauri/tauri.conf.json').read_text())['version']
base = f'https://github.com/thatBiologyStudent/viva/releases/download/v{version}/'
files = {
    'darwin-aarch64': f'Viva_{version}_aarch64.app.tar.gz',
    'windows-x86_64': f'Viva_{version}_x64-setup.exe',
}
platforms = {}
for platform, name in files.items():
    file, sig = root / 'release' / name, root / 'release' / f'{name}.sig'
    if file.exists() and sig.exists():
        platforms[platform] = {'signature': sig.read_text().strip(), 'url': base + name}
    else:
        print(f'Not included: {platform} ({name} or its .sig is missing)')
if not platforms:
    sys.exit('Nothing to publish. Run the build scripts first.')
out = {'version': version, 'pub_date': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'platforms': platforms}
(root / 'release/latest.json').write_text(json.dumps(out, indent=2) + '\n')
print(f'release/latest.json for {version}: {", ".join(platforms)}')
