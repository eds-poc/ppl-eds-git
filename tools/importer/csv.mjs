/* CSV files: the list of pages to import, and the reports. */

/**
 * The file's rows, as a spreadsheet shows them (blank ones too). Reads quoted fields, "" escapes
 * and line breaks inside quotes; the separator is the header's: a comma, or a semicolon or tab, as
 * spreadsheets write in some countries.
 * @param {string} source
 * @returns {string[][]}
 */
export function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, '');
  const header = text.split(/[\r\n]/).find((line) => line.trim()) || '';
  const separator = [',', ';', '\t'].map((s) => [s, header.split(s).length])
    .reduce((best, next) => (next[1] > best[1] ? next : best))[0];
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
    else if (c === separator) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      rows.push([...row, field]);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/** The file's rows as objects, by its header (blank rows left out). */
export function readCsv(source) {
  const [header = [], ...data] = parseCsv(source).filter((row) => row.some((v) => v.trim()));
  return data.map((row) => Object.fromEntries(header.map((name, i) => [name.trim(), row[i] ?? ''])));
}

const quote = (value) => (/[",\n\r]/.test(value) ? `"${String(value).replace(/"/g, '""')}"` : String(value));

/** Rows of objects as a CSV file with these columns. */
export function writeCsv(columns, rows) {
  return `${[columns, ...rows.map((row) => columns.map((name) => row[name] ?? ''))]
    .map((row) => row.map(quote).join(',')).join('\n')}\n`;
}
