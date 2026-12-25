/*
 * The find sync's settings (tools/find-sync/languages.json), as the actions read them (bundled
 * with them on deploy).
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export default require('../../../tools/find-sync/languages.json');
