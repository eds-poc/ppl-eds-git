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
import { readCsv, writeCsv } from './csv.mjs';

const COLUMNS = ['Language', 'EDS Reference Page URL', 'Reference Source', 'Live Page URL', 'EDS Page URL',
  'Page Type', 'Import Status', 'Missing Blocks', 'Structural Validation', 'Content Validation', 'Remarks'];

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
writeFileSync(sheet, writeCsv(COLUMNS, sorted));
console.log(`${sheet}: ${rows.size} pages (${added} rows from ${reports.length} report(s))`);
