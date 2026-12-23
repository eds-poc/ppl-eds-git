/*
 * Multilingual import script for the AEM Importer (`aem import`, this file:
 * tools/importer/import.js). One script for every language: a live page
 * (https://www.plazapremiumlounge.com/<lang>/<page>) becomes the EDS page /<lang>/<page> with
 * - the structure of the English EDS page /en-uk/<page> (multilingual/references.js: sections,
 *   their settings, blocks and variants, in order),
 * - the content of the live page itself (text, images, links, metadata), and of the live pages a
 *   section's dropdown option points to (e.g. ?faqId=158),
 * - the language's own block variants, where multilingual/config.js LANGUAGES gives any.
 * Nothing is translated, and no English text is used. A page whose relationship can't be shown
 * (not a site language, no English reference, a live "not found" or home page in its place) isn't
 * imported: the importer lists it with the reason. Every imported page has a report row (the
 * mapping sheet): see tools/importer/README.md.
 */
import {
  LANGUAGES, EDS_PREVIEW_ORIGIN,
} from './multilingual/config.js';
import savedReferences from './multilingual/references.js';
import { missingParts, pageType, resolvePage } from './multilingual/resolver.js';
import { fetchLiveDocument, liveContent, text } from './multilingual/live.js';
import MAPPERS, { simpleBlock } from './multilingual/mappers.js';
import {
  blockTable, metadataTable, sectionMetadata,
} from './multilingual/authoring.js';
import { leftovers, mediaLeftovers, validate } from './multilingual/validate.js';
import { openSnapshot } from './multilingual/snapshots.js';

// the live site's default share image: the English EDS pages set no image for it
const DEFAULT_SHARE_IMAGE = /\/meta_image_default\.[a-z]+$/i;
// with more of the live text than this without a place, a page is incomplete
const MOST_LEFT_OUT = 0.1;

/**
 * The block and variants a language uses for an English block (config.js LANGUAGES variants).
 * @param {string} language
 * @param {{ class: string, variants: string[] }} ref
 * @returns {{ class: string, variants: string[], remark: string }}
 */
function languageBlock(language, ref) {
  const key = [ref.class, ...ref.variants].join(' ');
  const own = LANGUAGES[language].variants[key];
  if (!own) return { class: ref.class, variants: ref.variants, remark: '' };
  const [cls, ...variants] = own.split(/\s+/);
  return { class: cls, variants, remark: `${language} uses "${own}" for English "${key}"` };
}

/**
 * The live page a section takes its content from: the page itself, or, for a section that belongs
 * to one of the page's dropdown options (Section Id = the option's id), the live page that option
 * links to (`?<namespace>=<id>`; Section Id `default` is the page itself). Null for a section of
 * an option the live page doesn't have (it mustn't take the page's own content).
 */
function sectionSource(section, liveUrl, options) {
  const id = section.data['section-id'];
  if (!id || id === 'default' || !options?.namespace) return liveUrl;
  if (!options.ids.includes(id)) return null;
  const url = new URL(liveUrl);
  url.searchParams.set(options.namespace, id);
  return url.href;
}

export default {
  /**
   * @param {{ document: Document, url: string,
   *   params: { originalURL?: string, references?: Object, reference?: Object } }} source
   *   From import-pages.mjs: `references`, the site's blocks as they are now, and `reference`, the
   *   EDS page this one takes its structure from ({ url, sections }), instead of references.js
   * @returns {Promise<Array<{ element: HTMLElement, path: string, report: Object }>>}
   */
  transform: async ({ document, url, params = {} }) => {
    const references = params.references || savedReferences;
    const input = params.originalURL || url;
    const snapshot = await openSnapshot(document, input);
    const liveUrl = snapshot?.liveUrl || input.replace(/[?&]host=[^&]*/, '');
    const page = resolvePage(liveUrl, document);
    const reference = params.reference || references.pages[page.referencePath];
    if (!page.issues.length && !reference) {
      page.issues.push(`no English reference ${page.referencePath} in references.js (run tools/importer/build-references.mjs ${page.referencePath})`);
    }
    if (page.issues.length) {
      throw new Error(`Not imported (${page.language}, ${liveUrl}): ${page.issues.join('; ')}`);
    }

    const remarks = [...page.remarks];
    const context = {
      folder: LANGUAGES[page.language].folder, liveUrl, remarks, asset: snapshot?.asset,
    };
    const meta = {
      Title: document.title.trim(),
      Description: document.querySelector('meta[name="description"]')?.content?.trim() || '',
      Image: document.querySelector('meta[property="og:image"]')?.content || '',
    };
    const metaText = `${meta.Title} ${meta.Description}`;
    if (DEFAULT_SHARE_IMAGE.test(meta.Image)) meta.Image = '';
    const base = liveContent(document);
    // each live page used, with the live elements its blocks took
    const sources = new Map([[liveUrl, { root: base, taken: new Set() }]]);
    const main = document.createElement('main');
    const written = [];
    let options = null;
    let dropdownMismatch = '';
    const review = [];
    // the blocks' settings taken from the reference page (they aren't text)
    const settings = [];
    // why the page is incomplete: content is missing because the importer can't place it
    const incomplete = [];
    const unsupported = new Set();
    const kind = pageType(liveUrl);
    const absent = kind ? missingParts(kind.type, base) : [];
    if (absent.length) review.push(`Page type ${kind.name}: the live page has no ${absent.join(' and no ')}: its layout may be another one`);

    // eslint-disable-next-line no-restricted-syntax
    for (const [s, section] of reference.sections.entries()) {
      if (s > 0) main.append(document.createElement('hr'));
      const sourceUrl = sectionSource(section, liveUrl, options);
      if (sourceUrl && !sources.has(sourceUrl)) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const doc = await (snapshot ? snapshot.load(sourceUrl) : fetchLiveDocument(sourceUrl));
          sources.set(sourceUrl, { root: liveContent(doc), taken: new Set() });
        } catch (error) {
          remarks.push(`Section ${s + 1}: the live page ${sourceUrl} couldn't be read (${error.message})`);
          sources.set(sourceUrl, null);
          incomplete.push(`the live page ${sourceUrl} couldn't be read`);
        }
      }
      const source = sourceUrl ? sources.get(sourceUrl) : null;
      const onlyText = section.items.length > 0 && section.items.every((ref) => ref.type !== 'block');
      if (onlyText) {
        const result = source ? MAPPERS.text({
          document, refs: section.items, live: source.root, taken: source.taken, context,
        }) : { missing: 'its live page has no content' };
        if (result.missing) remarks.push(`Section ${s + 1}: its text: not written, ${result.missing}`);
        else main.append(...result.nodes);
        written.push({ ref: { class: 'default', variants: ['text'] }, block: result.missing ? null : {}, rows: result.nodes });
      }
      // eslint-disable-next-line no-loop-func
      (onlyText ? [] : section.items).forEach((ref) => {
        if (ref.type !== 'block') {
          const result = source ? MAPPERS.default({
            document, ref, live: source.root, taken: source.taken, context,
          }) : { missing: 'its live page has no content' };
          if (result.unsupported) unsupported.add(`text <${ref.tag}>`);
          if (result.missing) remarks.push(`Section ${s + 1}: reference text <${ref.tag}> ("${ref.text.slice(0, 40)}"): not written, ${result.missing}`);
          else main.append(...result.nodes);
          written.push({
            ref: { class: 'default', variants: [ref.tag] }, block: result.missing ? null : {}, rows: result.nodes,
          });
          return;
        }
        const block = languageBlock(page.language, ref);
        if (block.remark) remarks.push(block.remark);
        const mapper = MAPPERS[ref.class] || simpleBlock(ref);
        let result;
        if (!sourceUrl) result = { missing: `the live dropdown has no option ${section.data['section-id']}` };
        else if (!source) result = { missing: 'its live page couldn\'t be read' };
        else if (!mapper) result = { missing: `the importer has no mapper for "${ref.class}" yet`, unsupported: true };
        else {
          result = mapper({
            document, ref, live: source.root, taken: source.taken, context,
          });
        }
        if (result.unsupported) unsupported.add(ref.class);
        if (result.missing) {
          remarks.push(`Section ${s + 1} ${[ref.class, ...ref.variants].join(' ')}: not written, ${result.missing}`);
          written.push({ ref, block, rows: null });
          return;
        }
        (result.remarks || []).forEach((r) => remarks.push(`Section ${s + 1}: ${r}`));
        settings.push(...(result.settings || []));
        (result.review || []).forEach((r) => review.push(`Section ${s + 1}: ${r}`));
        if (result.options) {
          options = result.options;
          if (snapshot && options.namespace
            && new URL(liveUrl).searchParams.has(options.namespace)) {
            throw new Error(`Start snapshot import from the default page without ?${options.namespace}; categories are loaded automatically`);
          }
        }
        const known = references.blocks[block.class];
        main.append(blockTable(document, known?.name || ref.name, block.variants, result.rows));
        written.push({ ref, block, rows: result.rows });
      });
      const metadata = sectionMetadata(document, section);
      if (metadata) main.append(metadata);
    }
    // the dropdown's options must be the English sections' ids (each section shows for one)
    if (options) {
      const english = reference.sections.map((sec) => sec.data['section-id']).filter((id) => id && id !== 'default');
      const missing = english.filter((id) => !options.ids.includes(id));
      const extra = options.ids.filter((id) => !english.includes(id));
      if (missing.length) remarks.push(`Dropdown: the live page has no option for section(s) ${missing.join(', ')}: they're written empty`);
      if (extra.length) {
        dropdownMismatch = `Dropdown: live option(s) ${extra.join(', ')} have no section on the reference page: not written`;
        remarks.push(dropdownMismatch);
      }
    }

    let image = '';
    if (meta.Image) {
      image = document.createElement('img');
      image.src = new URL(meta.Image, liveUrl).href;
    }
    main.append(metadataTable(document, [['Title', meta.Title], ['Description', meta.Description], ['Image', image]]));

    const used = [...sources.values()].filter(Boolean);
    // Category snapshots repeat the main page's title, filter and help cards.
    const sharedText = [...used[0].taken].map((node) => text(node));
    const ownTexts = (taken) => (snapshot ? used : [used[0]]).flatMap((source, i) => (
      leftovers(source.root, taken || source.taken)
        .filter((value) => i === 0 || !sharedText.some((shared) => shared.includes(value)))
    ));
    const leftOut = ownTexts();
    // (a category's page repeats the main page's images too)
    const unplaced = [...leftOut, ...mediaLeftovers(used[0].root, used[0].taken)];
    const size = (texts) => texts.join('').replace(/\s/g, '').length;
    const share = size(leftOut) / (size(ownTexts(new Set())) || 1);
    if (unsupported.size) incomplete.unshift(`no rule yet for: ${[...unsupported].join(', ')}`);
    if (share > MOST_LEFT_OUT) incomplete.push(`${Math.round(share * 100)}% of the live page's text has no place`);
    main.querySelectorAll('img').forEach(({ alt }) => {
      if (/^[a-z]+\d*-[a-z0-9]{8}$/i.test(alt)) remarks.push(`Image description "${alt}" looks like a file name: write a real one in AEM`);
    });
    const problems = validate({
      blocks: written,
      known: references.blocks,
      englishTexts: reference.sections
        .flatMap((sec) => sec.items.flatMap((i) => (i.rows || []).flat().map((c) => c.text)))
        .filter((value) => !settings.includes(value)),
      liveText: `${used.map((u) => text(u.root)).join(' ')} ${metaText}`,
      outputText: text(main),
      unplaced,
      metadata: meta,
    });
    problems.content.push(...review);
    if (snapshot && dropdownMismatch) problems.structure.push(dropdownMismatch);
    const structureOk = !problems.structure.length;
    const contentOk = !problems.content.length;
    const all = [...problems.structure, ...problems.content, ...problems.authoring];
    return [{
      element: main,
      path: page.edsPath,
      report: {
        Language: page.language,
        'EDS Reference Page URL': reference.url || `${EDS_PREVIEW_ORIGIN}${page.referencePath}`,
        'Live Page URL': liveUrl,
        'EDS Page URL': page.edsPath,
        'Page Type': kind?.name || '',
        // (Incomplete: content is missing; Needs Review: something to look at)
        'Import Status': (incomplete.length && 'Incomplete') || (all.length ? 'Needs Review' : 'Imported'),
        'Missing Blocks': [...unsupported].join(', '),
        'Structural Validation': structureOk ? 'Pass' : 'Fail',
        'Content Validation': contentOk ? 'Pass' : 'Fail',
        Remarks: [...incomplete.map((reason) => `Incomplete: ${reason}`), ...all, ...remarks, ...(snapshot?.remarks || [])].join(' • '),
      },
    }];
  },
};
