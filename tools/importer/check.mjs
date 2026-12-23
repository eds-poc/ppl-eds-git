/*
 * `-- --check`: what an import of these pages would need, before it's done. The pages are downloaded
 * and mapped as for an import (which then reuses the downloads), but no package is made.
 */
import { liveContent, text } from './multilingual/live.js';
import PAGE_TYPES from './multilingual/page-types.js';
import { missingParts, samePath } from './multilingual/resolver.js';

export const READY = 'Ready';
export const DIFFERENT = 'Known type, but something is different';
export const NO_REFERENCE = 'Known type, but no English page to take the layout from';
export const NEW_TYPE = 'New type';
export const NOT_POSSIBLE = 'Can\'t be imported';
const GROUPS = [READY, DIFFERENT, NO_REFERENCE, NEW_TYPE, NOT_POSSIBLE];

// the live site's own parts, to describe a page by
const PARTS = ['.pagebannerImg', '.title-wrapper', '.filter', '.accordion', '.card-wrapper', '.partners-wrapper', '.featured-card', '.newsListing', '.news-content', '.fr-view', 'form', 'table'];

/** The addresses a page is like, without its language: /offers/x → /offers/* */
export function folderOf(live) {
  const [first = '', ...rest] = samePath(live).split('/').slice(2);
  return `/${[first, ...rest.map(() => '*')].join('/')}`;
}

/**
 * What a live page has, and the page types it looks like (those with enough to tell them by).
 * @param {Document} document
 * @returns {{ structure: string, like: string[] }}
 */
export function describe(document) {
  const root = liveContent(document);
  const sections = [...root.querySelectorAll('section')].map((n) => n.className.trim().split(/\s+/)[0]).filter(Boolean);
  const parts = PARTS.filter((selector) => root.querySelector(selector));
  const like = Object.entries(PAGE_TYPES)
    .filter(([, type]) => type.livePage.length > 1 && !missingParts(type, root).length)
    .map(([name]) => name);
  const found = [...new Set(sections.map((name) => `section.${name}`)), ...parts];
  return { structure: found.join(', ') || (text(root) ? 'text without known parts' : 'no content'), like };
}

/**
 * The group a page belongs in.
 * @param {Object} row Its report row; `cause`: 'reference' when it has no page to take the layout
 *   from, 'other' when it can't be imported for another reason
 */
function groupOf(row) {
  if (row.cause === 'other') return NOT_POSSIBLE;
  if (row.cause === 'reference') return row['Page Type'] ? NO_REFERENCE : NEW_TYPE;
  if (row['Import Status'] === 'Not Imported') return NOT_POSSIBLE;
  if (row['Page Type'] && (row['Import Status'] === 'Incomplete' || row.different)) return DIFFERENT;
  return row['Import Status'] === 'Incomplete' ? NEW_TYPE : READY;
}

const notes = (row) => {
  const all = (row.Remarks || '').split(' • ').filter((note) => note && !/^(Link|Snapshot|URL change)/.test(note));
  if (row.cause !== 'reference') return all;
  if (/the folder has no pages on EDS/.test(all[0])) return [`EDS has no pages yet in ${new URL(row['EDS Reference Page URL']).pathname}/`];
  return /HTTP 404|the page is empty/.test(all[0]) ? ['EDS has no English page with the same path'] : all;
};
const unique = (values) => [...new Set(values.filter(Boolean))];

/**
 * Sorts the pages into groups (each row gets its `Check Result`), and describes them.
 * @param {Object[]} rows
 * @returns {string} The text to show
 */
export function summarize(rows) {
  rows.forEach((row) => { row['Check Result'] = groupOf(row); });
  const lines = [];
  GROUPS.forEach((group) => {
    const inGroup = rows.filter((row) => row['Check Result'] === group);
    if (!inGroup.length) return;
    lines.push('', `${group.toUpperCase()}: ${inGroup.length} page(s)`);
    const kinds = new Map();
    inGroup.forEach((row) => {
      const kind = row['Page Type'] || folderOf(row['Live Page URL']);
      kinds.set(kind, [...(kinds.get(kind) || []), row]);
    });
    kinds.forEach((pages, kind) => {
      lines.push(`  ${kind}: ${pages.length}${group === READY ? '' : `, e.g. ${pages[0]['Live Page URL']}`}`);
      if (group === READY) {
        const review = pages.filter((row) => row['Import Status'] === 'Needs Review').length;
        if (review) lines.push(`     ${review} will need a review (see the report)`);
        return;
      }
      const blocks = unique(pages.flatMap((row) => (row['Missing Blocks'] || '').split(', ')));
      if (blocks.length) lines.push(`     blocks without a rule yet: ${blocks.join(', ')}`);
      unique(pages.map((row) => row['Live Structure'])).slice(0, 3).forEach((structure) => lines.push(`     on the live page: ${structure}`));
      const like = unique(pages.flatMap((row) => row.like || []));
      if (like.length && group === NEW_TYPE) lines.push(`     looks like: ${like.join(', ')} (if so, add "${kind.replace(/(\/\*)+$/, '/*')}" to it in page-types.js)`);
      unique(pages.flatMap((row) => notes(row).slice(0, 2))).slice(0, 3)
        .forEach((note) => lines.push(`     ${note.slice(0, 220)}`));
    });
  });
  return lines.join('\n').trim();
}
