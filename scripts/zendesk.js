/*
 * Zendesk: the chat widget (Web Widget), set up with the page metadata `zendesk-key` (e.g.
 * 9168fc28-fad9-46f5-ad06-94c99ba1f806, set for every page in the metadata sheet). This does what
 * the provider's snippet does, without an inline script (the page's Content Security Policy only
 * runs scripts added by its own scripts): snippet.js with the key, its script element's id
 * `ze-snippet` (as the snippet's, which the widget looks for).
 */
import { getMetadata, loadScript } from './aem.js';

const SRC = 'https://static.zdassets.com/ekr/snippet.js';
// a widget key: letters, digits and dashes (e.g. 9168fc28-fad9-46f5-ad06-94c99ba1f806)
const KEY = /^[A-Za-z0-9-]+$/;

/**
 * Starts the Zendesk chat widget on a page, when the metadata `zendesk-key` is a widget key.
 */
export default async function initZendesk() {
  const key = getMetadata('zendesk-key').trim();
  if (!KEY.test(key)) return;
  try {
    await loadScript(`${SRC}?key=${encodeURIComponent(key)}`, { id: 'ze-snippet' });
  } catch {
    // eslint-disable-next-line no-console
    console.warn('Zendesk failed to load', key);
  }
}
