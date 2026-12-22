/*
 * Content Authoring: the import document the AEM Importer turns into the page (and, for this
 * XWalk project, into Universal Editor content by the project's component models): block tables
 * (`Name (variant, variant)` then the rows), a section break (<hr>) between sections, a Section
 * Metadata table for a section's settings, and the Metadata table.
 */

/**
 * A table, as the importer's WebImporter.DOMUtils.createTable makes it (a header cell spanning
 * every column, then the rows). Built here so a cell can hold several nodes, and text always goes
 * in as text (a string the importer reads as HTML would break on "A & B" or "<").
 * @param {Array<Array<string|Node|Node[]>>} rows The first row is the header
 * @param {Document} document
 * @returns {HTMLTableElement}
 */
export function createTable(rows, document) {
  const table = document.createElement('table');
  const width = Math.max(...rows.map((r) => r.length));
  rows.forEach((row, i) => {
    const tr = document.createElement('tr');
    row.forEach((value, c) => {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0 && width > 1) td.colSpan = width;
      // (a shorter row is one of the block's own fields: a single cell across the table)
      else if (c === row.length - 1 && row.length < width) td.colSpan = width - c;
      [].concat(value).forEach((v) => td.append(typeof v === 'string' ? document.createTextNode(v) : v));
      tr.append(td);
    });
    table.append(tr);
  });
  return table;
}

/**
 * A block table.
 * @param {Document} document
 * @param {string} name The block's name (its Universal Editor definition's, e.g. "Accordion")
 * @param {string[]} variants
 * @param {Array<Array<string|Node>>} rows
 * @returns {HTMLTableElement}
 */
export function blockTable(document, name, variants, rows) {
  const header = variants.length ? `${name} (${variants.join(', ')})` : name;
  return createTable([[header], ...rows], document);
}

/**
 * A hint for the AEM conversion: the content after it goes to this field of the block's model. For
 * a cell several fields share, where the first ones may be empty (e.g. a heading without a small
 * line above it).
 * @param {Document} document
 * @param {string} name The field's name (component-models.json)
 * @returns {Comment}
 */
export function fieldHint(document, name) {
  return document.createComment(` field:${name} `);
}

/**
 * A section's Section Metadata table: its style (the English section's classes) and its settings
 * (its data attributes, e.g. section-id), under the names of the section model's fields, as the AEM
 * conversion needs them; null when it has none.
 * @param {Document} document
 * @param {{ classes: string[], data: Object<string, string> }} section
 * @returns {HTMLTableElement|null}
 */
export function sectionMetadata(document, section) {
  const rows = [];
  if (section.classes.length) rows.push(['style', section.classes.join(', ')]);
  Object.entries(section.data).forEach(([key, value]) => rows.push([key, value]));
  return rows.length ? createTable([['Section Metadata'], ...rows], document) : null;
}

/**
 * The page's Metadata table.
 * @param {Document} document
 * @param {Array<[string, string|Node]>} entries
 * @returns {HTMLTableElement}
 */
export function metadataTable(document, entries) {
  return createTable([['Metadata'], ...entries.filter(([, v]) => v)], document);
}
