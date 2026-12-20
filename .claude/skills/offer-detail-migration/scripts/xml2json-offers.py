"""Offer page XML -> Sling import JSON, one file per page.

usage: python3 -I xml2json-offers.py <xml dir> <json dir> <locale> [site]
  <xml dir>   migration-work/jcr-content/<locale>/offers (as build-offers.mjs writes it; regenerate
              it right before converting, the model check script rewrites that folder)
  <json dir>  a new, empty folder outside content/ (e.g. /tmp/offers-json); a page in a sub-folder
              is written as "<folder>~<page>.json"
  <locale>    the site's language folder (en-uk, zh-cn, ...)
  [site]      the site root on Author (default /content/ppl-eds-git)

Values: `{Boolean}true` becomes a Boolean, `[a,b]` a list, and links to /<locale>/... the site path.
A `{Date}` value (published-date) is left out: the import can't type it, so set-page-props.py sets it.
The embed code (`code`) is left as authored: its links are text, served as written.
"""
import json
import os
import sys
import xml.dom.minidom as m

if len(sys.argv) < 4:
    sys.exit(__doc__)
src, dest, LOCALE = sys.argv[1], sys.argv[2], sys.argv[3]
SITE = sys.argv[4] if len(sys.argv) > 4 else '/content/ppl-eds-git'


def conv(key, v):
    if v == '{Boolean}true':
        return True
    if v.startswith('{Date}'):
        return None
    if key != 'code':
        v = v.replace(f'href="/{LOCALE}/', f'href="{SITE}/{LOCALE}/')
    if key != 'code' and v.startswith('[') and v.endswith(']'):
        return [x for x in v[1:-1].split(',') if x]
    return v


def node(e):
    d = {}
    for k, v in e.attributes.items():
        if k.startswith('xmlns'):
            continue
        value = conv(k, v)
        if value is not None:
            d[k] = value
    for c in e.childNodes:
        if c.nodeType == c.ELEMENT_NODE:
            d[c.tagName] = node(c)
    return d


os.makedirs(dest, exist_ok=True)
for folder, _, files in os.walk(src):
    for f in sorted(files):
        if not f.endswith('.xml'):
            continue
        rel = os.path.relpath(os.path.join(folder, f[:-4]), src)
        out = node(m.parse(os.path.join(folder, f)).documentElement)
        name = rel.replace(os.sep, '~') + '.json'
        with open(os.path.join(dest, name), 'w', encoding='utf-8') as fh:
            json.dump(out, fh, ensure_ascii=False)
        s = json.dumps(out)
        print(name, 'nodes:', s.count('jcr:primaryType'), 'bytes:', len(s))
