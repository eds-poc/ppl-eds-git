"""Offer page XML -> Sling import JSON, one file per page.

usage: python3 -I xml2json-offers.py <xml dir> <json dir> [site]
  <xml dir>   migration-work/jcr-content/en-uk/offers (as build-offers.mjs writes it; regenerate it
              right before converting, the model check script rewrites that folder)
  <json dir>  a new, empty folder outside content/ (e.g. /tmp/offers-json); a page in a sub-folder
              is written as "<folder>~<page>.json"
  [site]      the site root on Author (default /content/ppl-eds-git)

Values: `{Boolean}true` becomes a Boolean, `[a,b]` a list, and links to /en-uk/... the site path.
The embed code (`code`) is left as authored: its links are text, served as written.
"""
import json
import os
import sys
import xml.dom.minidom as m

src, dest = sys.argv[1], sys.argv[2]
SITE = sys.argv[3] if len(sys.argv) > 3 else '/content/ppl-eds-git'


def conv(key, v):
    if v == '{Boolean}true':
        return True
    if key != 'code':
        v = v.replace('href="/en-uk/', f'href="{SITE}/en-uk/')
    if key != 'code' and v.startswith('[') and v.endswith(']'):
        return [x for x in v[1:-1].split(',') if x]
    return v


def node(e):
    d = {}
    for k, v in e.attributes.items():
        if k.startswith('xmlns'):
            continue
        d[k] = conv(k, v)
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
