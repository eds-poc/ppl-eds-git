"""Updates only the Embed Code (`code`) of existing offer pages on AEM Author, from the import JSON
written by xml2json-offers.py, then reads each value back and checks it.

usage: AUTHOR=https://author-pXXXX-eYYYY.adobeaemcloud.com \
         python3 -I update-embed-code.py <json dir> <locale> [site] [--check]
  pages are below <site>/<locale>/offers (site defaults to /content/ppl-eds-git)
  --check        compare only, change nothing (run this first)
Credentials are added to Author requests automatically; never pass a token.
Author stores a no-break space as &nbsp;, which is the same text.
"""
import json
import os
import subprocess
import sys
import tempfile

A = os.environ.get('AUTHOR') or sys.exit('set AUTHOR to the site\'s AEM Author')
args = [a for a in sys.argv[1:] if not a.startswith('--')]
CHECK = '--check' in sys.argv
if len(args) < 2:
    sys.exit(__doc__)
src, locale = args[0], args[1]
B = f"{args[2] if len(args) > 2 else '/content/ppl-eds-git'}/{locale}/offers"


def curl(*a):
    return subprocess.run(['curl', '-s', '-A', 'AEM-Coder/1.0', *a], capture_output=True, text=True).stdout


def stored(path):
    try:
        return json.loads(curl(f'{A}{path}.json')).get('code', '')
    except json.JSONDecodeError:
        return None


token = None if CHECK else json.loads(curl(f'{A}/libs/granite/csrf/token.json'))['token']
work = tempfile.mkdtemp(prefix='codes.', dir='/tmp')
for f in sorted(os.listdir(src)):
    if not f.endswith('.json'):
        continue
    rel = f[:-5].replace('~', '/')
    with open(os.path.join(src, f), encoding='utf-8') as fh:
        root = json.load(fh)['jcr:content']['root']
    for sname, s in root.items():
        if not isinstance(s, dict):
            continue
        for bname, b in s.items():
            if not (isinstance(b, dict) and b.get('name') == 'Embed Code'):
                continue
            code = b['item_0']['code']
            path = f'{B}/{rel}/jcr:content/root/{sname}/{bname}/item_0'
            before = stored(path)
            if before is None:
                print('MISSING', rel, sname, bname, '(no such item on Author)')
                continue
            same = before.replace('&nbsp;', '\xa0') == code
            if CHECK or same:
                print('same' if same else 'DIFFERS', rel, sname, bname)
                continue
            tmp = os.path.join(work, f'{f[:-5]}-{sname}-{bname}.txt')
            with open(tmp, 'w', encoding='utf-8') as fh:
                fh.write(code)
            status = curl('-o', '/dev/null', '-w', '%{http_code}', '-H', f'CSRF-Token: {token}',
                          '-F', f'code=<{tmp};type=text/plain;charset=utf-8', '-F', '_charset_=utf-8', f'{A}{path}')
            back = stored(path) or ''
            ok = back.replace('&nbsp;', '\xa0') == code
            print(status, rel, sname, bname, 'match' if ok else f'MISMATCH {len(back)} vs {len(code)}')
