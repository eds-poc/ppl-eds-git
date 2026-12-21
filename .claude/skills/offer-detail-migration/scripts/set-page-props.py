"""Sets the offers-list page properties of offer pages on AEM Author from the JCR XML that
build-offers.mjs writes: tag, showonhomepage (Boolean), published-date (Date), image (card and
share image), breadcrumb (Boolean) and partner-member-name. Typed values are sent with Sling
type hints, which the page import can't do. Only properties the XML has are set; nothing is removed.

usage: AUTHOR=https://author-pXXXX-eYYYY.adobeaemcloud.com \\
         python3 -I set-page-props.py <xml dir> <locale> [site] [--check]
  <xml dir>  migration-work/jcr-content/<locale>/offers (regenerate it right before: the model
             check script rewrites that folder)
  --check    compare only, change nothing (run this first)
Credentials are added to Author requests automatically; never pass a token.
"""
import json
import os
from datetime import datetime
import subprocess
import sys
import xml.dom.minidom as m

A = os.environ.get('AUTHOR') or sys.exit('set AUTHOR to the site\'s AEM Author')
args = [a for a in sys.argv[1:] if not a.startswith('--')]
CHECK = '--check' in sys.argv
if len(args) < 2:
    sys.exit(__doc__)
src, locale = args[0], args[1]
B = f"{args[2] if len(args) > 2 else '/content/ppl-eds-git'}/{locale}/offers"
PROPS = {
    'tag': None, 'showonhomepage': 'Boolean', 'published-date': 'Date', 'image': None,
    'breadcrumb': 'Boolean', 'partner-member-name': None,
}


def curl(*a):
    return subprocess.run(['curl', '-s', '-A', 'AEM-Coder/1.0', *a], capture_output=True, text=True).stdout


def wanted(xml_file):
    content = m.parse(xml_file).getElementsByTagName('jcr:content')[0]
    out = {}
    for name in PROPS:
        if content.hasAttribute(name):
            v = content.getAttribute(name)
            out[name] = v.split('}', 1)[1] if v.startswith('{') else v
    return out


def day(value):
    """A date as YYYY-MM-DD: Author's JSON gives "Tue Oct 13 2026 00:00:00 GMT+0000", the XML
    an ISO date."""
    text = str(value)
    try:
        return datetime.strptime(text[:15], '%a %b %d %Y').strftime('%Y-%m-%d')
    except ValueError:
        return text[:10]


def same(name, want, have):
    if have is None:
        return False
    if PROPS[name] == 'Boolean':
        return str(have).lower() == want.lower()
    if PROPS[name] == 'Date':
        return day(have) == day(want)
    return have == want


token = None if CHECK else json.loads(curl(f'{A}/libs/granite/csrf/token.json'))['token']
for folder, _, files in os.walk(src):
    for f in sorted(files):
        if not f.endswith('.xml'):
            continue
        rel = os.path.relpath(os.path.join(folder, f[:-4]), src)
        props = wanted(os.path.join(folder, f))
        if not props:
            continue
        path = f'{B}/{rel}/jcr:content'
        try:
            have = json.loads(curl(f'{A}{path}.json'))
        except json.JSONDecodeError:
            print('MISSING', rel)
            continue
        todo = {k: v for k, v in props.items() if not same(k, v, have.get(k))}
        if CHECK or not todo:
            print('same' if not todo else 'DIFFERS ' + ', '.join(todo), rel)
            continue
        form = []
        for k, v in todo.items():
            form += ['--form-string', f'{k}={v}']
            if PROPS[k]:
                form += ['--form-string', f'{k}@TypeHint={PROPS[k]}']
        status = curl('-o', '/dev/null', '-w', '%{http_code}', '-H', f'CSRF-Token: {token}',
                      '--form-string', '_charset_=utf-8', *form, f'{A}{path}')
        back = json.loads(curl(f'{A}{path}.json'))
        bad = [k for k, v in props.items() if not same(k, v, back.get(k))]
        print(status, rel, 'set ' + ', '.join(todo), 'MISMATCH ' + ', '.join(bad) if bad else 'match')
