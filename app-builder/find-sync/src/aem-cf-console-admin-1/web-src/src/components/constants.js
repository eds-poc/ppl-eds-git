import settings from '../../../../../../../tools/find-sync/languages.json';

export const EXTENSION_ID = 'ppl-find-locations-csv';
// the AEM Author whose Content Fragments console shows the button (others: no button)
export const AUTHOR_HOST = new URL(settings.author).host;
// the action the dialog calls (the build writes the actions' addresses into config.json)
export const ACTION = 'find-csv/csv';
