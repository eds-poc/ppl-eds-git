"""Compares each offer page as AEM Author delivers it to Edge Delivery (franklin.delivery) with the
import JSON written by xml2json-offers.py: title, description, embed code, banner, heading, widget.

usage: python3 -I verify-author.py <json dir> <delivery base>
  <delivery base>  e.g. $AUTHOR/bin/franklin.delivery/eds-poc/ppl-eds-git/main/en-uk/offers/
Read-only. Credentials are added to Author requests automatically; never pass a token.
"""
import json, os, re, subprocess, html, sys
from html.parser import HTMLParser

SRC, A = sys.argv[1], sys.argv[2].rstrip('/') + '/'
norm = lambda s: re.sub(r'\s+', ' ', s).strip()


class Cells(HTMLParser):
    """Collects block divs (class + rows of cell texts) and img/meta tags."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.blocks, self.imgs, self.meta, self.title = [], [], [], {}, ''
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'img':
            self.imgs.append(a)
        if tag == 'meta':
            k = a.get('name') or a.get('property')
            if k:
                self.meta[k] = a.get('content', '')
        if tag == 'title':
            self.in_title = True
        if tag == 'div':
            cls = a.get('class', '')
            depth = len(self.stack)
            self.stack.append(cls)
            if cls and cls.split()[0] in ('embed-code', 'image', 'title', 'product-passes', 'property-filter'):
                self.blocks.append({'cls': cls, 'depth': depth, 'rows': []})
            elif self.blocks and depth == self.blocks[-1]['depth'] + 1 and self.blocks[-1].get('open', True):
                self.blocks[-1]['rows'].append([])
            elif self.blocks and depth == self.blocks[-1]['depth'] + 2 and self.blocks[-1]['rows']:
                self.blocks[-1]['rows'][-1].append('')

    def handle_endtag(self, tag):
        if tag == 'title':
            self.in_title = False
        if tag == 'div' and self.stack:
            self.stack.pop()
            if self.blocks and len(self.stack) == self.blocks[-1]['depth']:
                self.blocks[-1]['open'] = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        b = self.blocks[-1] if self.blocks else None
        if b and b.get('open', True) and b['rows'] and b['rows'][-1]:
            b['rows'][-1][-1] += data


report = []
for f in sorted(x for x in os.listdir(SRC) if x.endswith('.json')):
    rel = f[:-5].replace('~', '/')
    page = json.load(open(os.path.join(SRC, f), encoding='utf-8'))
    out = subprocess.run(['curl', '-s', '-A', 'AEM-Coder/1.0', A + rel], capture_output=True, text=True).stdout
    p = Cells(); p.feed(out)
    jc = page['jcr:content']; root = jc['root']
    want_codes = [item['code'] for s in root.values() if isinstance(s, dict)
                  for b in s.values() if isinstance(b, dict) and b.get('name') == 'Embed Code'
                  for item in b.values() if isinstance(item, dict) and 'code' in item]
    want_codes = [html.unescape(re.sub(r'^<pre>|</pre>$', '', c)) for c in want_codes]
    got_codes = [b['rows'][0][1] if b['rows'] and len(b['rows'][0]) > 1 else '' for b in p.blocks if b['cls'].startswith('embed-code')]
    codes_ok = len(want_codes) == len(got_codes) and all(norm(w) == norm(g) for w, g in zip(want_codes, got_codes))
    issues = []
    if not codes_ok:
        for i, (w, g) in enumerate(zip(want_codes, got_codes)):
            if norm(w) != norm(g):
                a, b = norm(w), norm(g)
                k = next((j for j in range(min(len(a), len(b))) if a[j] != b[j]), min(len(a), len(b)))
                issues.append(f'embed {i}: differs at {k} want={a[k-40:k+60]!r} got={b[k-40:k+60]!r}')
        if len(want_codes) != len(got_codes):
            issues.append(f'embeds want {len(want_codes)} got {len(got_codes)}')
    banner = next((b for b in p.blocks if b['cls'].startswith('image')), None)
    want_banner = root.get('section', {}).get('block', {}).get('item_0', {}).get('image')
    banner_img = [i for i in p.imgs if 'ppl-eds/en-uk/offers' in (i.get('src') or '') and not i.get('src', '').startswith('data:')]
    if want_banner and not banner:
        issues.append('no banner block')
    title_block = next((b for b in p.blocks if b['cls'].startswith('title')), None)
    heading = title_block and norm(title_block['rows'][0][0]) if title_block and title_block['rows'] else ''
    widget = next((b for b in p.blocks if b['cls'].split()[0] in ('product-passes', 'property-filter')), None)
    report.append(f"{rel}: title={'ok' if norm(p.title).startswith(norm(jc['jcr:title'])[:30]) else 'DIFF ' + p.title[:40]} "
                  f"desc={'ok' if norm(p.meta.get('description', '')) == norm(jc.get('jcr:description', '')) else 'DIFF'} "
                  f"embeds={len(got_codes)}/{len(want_codes)} code={'ok' if codes_ok else 'DIFF'} "
                  f"banner={'-' if not want_banner else ('ok ' + (banner_img[0].get('src', '')[:60] if banner_img else 'NO IMG'))} "
                  f"heading={heading[:30]!r} widget={widget and [r[0] + '=' + norm(r[1])[:25] for r in widget['rows'] if len(r) > 1]}")
    report.extend('   ' + i for i in issues)
print('\n'.join(report))
