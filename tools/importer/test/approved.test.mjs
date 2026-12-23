// The approved example of each page type (approved.mjs), imported again: it must come out the same.
// When a difference is what you want, check the page in AEM and approve it again:
//   npm run import <its live address> -- --approve
// Usage: node --test tools/importer/test/approved.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { examples, replay } from '../approved.mjs';
import { importPages } from '../import-pages.mjs';

examples().forEach((folder) => {
  test(`${basename(folder)}: the approved example comes out the same`, async () => {
    const { live, status } = JSON.parse(readFileSync(resolve(folder, 'example.json'), 'utf8'));
    const result = await replay(folder, importPages);
    assert.equal(result.status, status, `${live}: ${result.remarks}`);
    assert.equal(result.content, readFileSync(resolve(folder, 'content.xml'), 'utf8'), live);
  });
});
