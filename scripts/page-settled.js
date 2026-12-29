/*
 * The page settled: the moment the delayed phase starts (scripts.js loadDelayed, 3 seconds after
 * the page shows). Work that isn't needed to show the page waits for it, so it doesn't compete
 * with the page's own loading (e.g. the captcha, the Book Now dialog's Booking Widget).
 */

let markSettled;
const settled = new Promise((resolve) => { markSettled = resolve; });

/**
 * Marks the page as settled (called once, by scripts.js at the start of the delayed phase).
 */
export function markPageSettled() {
  markSettled();
}

/**
 * Resolves once the page has settled.
 * @returns {Promise<void>}
 */
export default function whenPageSettled() {
  return settled;
}
