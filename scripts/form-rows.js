/*
 * The authored rows of the form blocks built with buildForm (scripts/forms.js): Contact Form,
 * Signup Form, Profile Form and Booking Form, one row per field (Field | Label | Placeholder |
 * Required | Error). Document Authoring writes the five cells as they are. Universal Editor writes
 * a field item in four: its Required and Error are one cell (the models' `validation_required` and
 * `validation_error`, grouped to stay within four cells). prepareFormRows splits that cell back
 * into the two, so the block reads the same rows either way, and gives a function that keeps the
 * editor's attributes (data-aue-*) on the built fields, once the form is built.
 */
import { fieldElement } from './forms.js';
import { moveInstrumentation } from './scripts.js';

// the Required cell's yes (as scripts/forms.js reads it), and its no; a boolean field writes
// `true` or `false`
const YES = /^(yes|y|true|required|x|✓)$/i;
const NO = /^(no|n|false)$/i;
// the rows that aren't fields: the button's text and the messages
const TEXT_ROWS = ['submit', 'success', 'error', 'captcha'];

/**
 * The lines of a cell: its paragraphs or list items, or its text split at line breaks.
 * @param {Element} cell
 * @returns {string[]}
 */
function cellLines(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const parts = copy.querySelector('p, li') ? [...copy.querySelectorAll('p, li')] : [copy];
  return parts.flatMap((part) => part.textContent.split('\n')).map((line) => line.trim()).filter(Boolean);
}

/**
 * A Universal Editor field row (four cells: Field | Label | Placeholder | Required and Error) as
 * the five cells of Document Authoring's: the Required cell `yes` (or empty), the Error cell its
 * lines (line 1, the message when empty; line 2, when the format is wrong).
 * @param {Element} row
 */
function splitValidation(row) {
  const grouped = row.children[3];
  const lines = cellLines(grouped);
  const required = document.createElement('div');
  if (lines.some((line) => YES.test(line))) required.textContent = 'yes';
  const error = document.createElement('div');
  lines.filter((line) => !YES.test(line) && !NO.test(line)).forEach((line) => {
    const p = document.createElement('p');
    p.textContent = line;
    error.append(p);
  });
  grouped.replaceWith(required, error);
}

/**
 * Prepares a form block's rows for buildForm (scripts/forms.js): Universal Editor's field rows in
 * Document Authoring's five cells. Call it before reading the rows.
 * @param {Element} block The block, its rows as authored
 * @param {object} fields The block's fields, by name (`{ key, … }`), as given to buildForm
 * @returns {function(HTMLFormElement): void} Moves each row's editor attributes to what was built
 *   from it (the field, the button, the line of text), once buildForm has built the form
 */
export default function prepareFormRows(block, fields) {
  const rows = [...block.children].map((row) => {
    if (row.children.length === 4) splitValidation(row);
    const cells = [...row.children];
    // what buildForm builds from the row (the same checks, in the same order)
    if (!row.textContent.trim() && !row.querySelector('img, picture')) return { row };
    const name = cells[0]?.textContent.trim();
    const field = cells.length > 1 ? fields[name] : null;
    if (field) return { row, key: cells[1]?.textContent.trim() ? field.key : '' };
    if (cells.length > 1 && TEXT_ROWS.includes(name)) return { row, submit: name === 'submit' };
    if (cells.slice(1).some((cell) => cell.textContent.trim())) return { row };
    return { row, text: true };
  });

  return (form) => {
    const texts = [...form.querySelectorAll('.form-content')];
    rows.forEach(({
      row, key, submit, text,
    }) => {
      let target = null;
      if (key) target = fieldElement(form, key);
      else if (submit) target = form.querySelector('.form-submit');
      else if (text) target = texts.shift();
      if (target) moveInstrumentation(row, target);
    });
  };
}
