#!/usr/bin/env node
/*
 * Merges AEM Importer reports into one mapping sheet (CSV), one row per EDS page: a page imported
 * again replaces its earlier row, so the sheet always shows each page's latest import.
 *
 *   node tools/importer/merge-reports.mjs <sheet.csv> <report.csv|report.json> [more reports…]
 *
 * Save the importer's downloaded report as CSV (or JSON: an array of rows) first. The sheet is
 * created if it doesn't exist. Columns: the import script's report (tools/importer/import.js).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const COLUMNS = ['Language', 'English EDS URL', 'Live Page URL', 'EDS Page URL', 'Import Status',
  'Structural Validation', 'Content Validation', 'Remarks'];

/** CSV text → rows of objects (quoted fields, "" escapes, line breaks inside quotes). */
function readCsv(textIn) {
  const text = textIn.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [header = [], ...data] = rows.filter((r) => r.some((v) => v.trim()));
  return data.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const quote = (v) => (/[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const read = (file) => (file.endsWith('.json') ? JSON.parse(readFileSync(file, 'utf8')) : readCsv(readFileSync(file, 'utf8')));

const [sheet, ...reports] = process.argv.slice(2);
if (!sheet || !reports.length) {
  console.error('Usage: node tools/importer/merge-reports.mjs <sheet.csv> <report.csv|.json> …');
  process.exit(1);
}
const rows = new Map();
(existsSync(sheet) ? readCsv(readFileSync(sheet, 'utf8')) : []).forEach((r) => rows.set(r['EDS Page URL'], r));
let added = 0;
reports.forEach((file) => read(file).forEach((r) => {
  if (!r['EDS Page URL']) return;
  rows.set(r['EDS Page URL'], r);
  added += 1;
}));
const sorted = [...rows.values()].sort((a, b) => `${a.Language}${a['EDS Page URL']}`.localeCompare(`${b.Language}${b['EDS Page URL']}`));
writeFileSync(sheet, `${[COLUMNS.join(','), ...sorted.map((r) => COLUMNS.map((c) => quote(r[c] ?? '')).join(','))].join('\n')}\n`);
console.log(`${sheet}: ${rows.size} pages (${added} rows from ${reports.length} report(s))`);
