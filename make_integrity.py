#!/usr/bin/env python3
"""Run this every time you change any JavaScript file of the site, then upload the result to GitHub.

    python3 make_integrity.py /path/to/arba

It copies every script of the site next to this file (flat, no folders: assets/app.js becomes assets__app.js, so it can be uploaded from a phone) and writes integrity.json (SHA-256 of each file).
Every script the site can run is listed, because the site's CSP allows no inline code.
"""
import hashlib, json, os, shutil, sys

root = sys.argv[1] if len(sys.argv) > 1 else '../arba'
files = sorted(f'assets/{n}' for n in os.listdir(os.path.join(root, 'assets')) if n.endswith('.js')) + ['sw.js']
here = os.path.dirname(os.path.abspath(__file__))
out = {}
for f in files:
    src = os.path.join(root, f)
    dst = os.path.join(here, f.replace('/', '__'))
    shutil.copyfile(src, dst)
    out[f] = hashlib.sha256(open(src, 'rb').read()).hexdigest()
version = sys.argv[2] if len(sys.argv) > 2 else 'unversioned'
json.dump({'version': version, 'files': out}, open(os.path.join(here, 'integrity.json'), 'w'), indent=2)
print(f'{len(out)} files fingerprinted (version {version})')
