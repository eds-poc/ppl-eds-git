/*
 * The find sync's settings (tools/find-sync/languages.json), as the actions read them (bundled
 * with them on deploy).
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export default require('../../../tools/find-sync/languages.json');

/** The location models (tools/find-sync/models.json): their fields, for the CSV import. */
export const definitions = require('../../../tools/find-sync/models.json');
