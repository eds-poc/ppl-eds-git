/*
 * The location models: one fragment per location, with a Details tab (the shared values) and one
 * tab per language (that language's text and its Show switch). Generated from languages.json, so
 * a new language is one settings line plus a model update (see ../README.md).
 */

// the text fields of each level, in every language tab (after the Show switch)
export const TEXT_FIELDS = {
  region: ['displayName'],
  country: ['displayName'],
  city: ['displayName', 'seoTitle', 'seoDescription'],
  airport: ['displayName', 'seoTitle', 'seoDescription'],
  lounge: ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords'],
};
// the shared fields of each level, on the Details tab (then Order and Active)
export const DETAIL_FIELDS = {
  region: ['regionCode', 'pageName'],
  country: ['countryCode', 'pageName'],
  city: ['cityCode', 'pageName', 'icon', 'seoImage'],
  airport: ['iataCode', 'pageName', 'seoImage'],
  lounge: ['propertyCode', 'pageName', 'seoImage'],
};
// the fields a language's tab holds, besides its text
export const SHOW_FIELD = 'show';

/**
 * A field's name in one language: English plain, the others with the language's suffix
 * (`displayName_zh_cn`).
 * @param {string} name
 * @param {string} [suffix] languages.json `fields`
 * @returns {string}
 */
export function fieldName(name, suffix) {
  return suffix ? `${name}_${suffix}` : name;
}

const TEXT = {
  displayName: (level) => ({
    type: 'text',
    label: 'Display name',
    description: {
      region: 'The name in the Locations menu, e.g. Asia Pacific.',
      country: 'The name in the Locations menu, e.g. Chinese Mainland.',
      city: 'The name in the menu and on the page, e.g. Beijing (PEK/PKX).',
      airport: 'The name in the menu and on the page, e.g. Beijing Capital International Airport (PEK).',
      lounge: 'Optional: the lounge page shows the name from the properties service.',
    }[level],
  }),
  seoTitle: (level) => ({
    type: 'text',
    label: 'SEO title',
    description: {
      city: 'Optional page title; without one, the language\'s "Lounges in {name}" wording.',
      airport: 'The page title (browser tab, search results); without one, the display name.',
      lounge: 'The page title (browser tab, search results).',
    }[level],
  }),
  seoDescription: () => ({
    type: 'long-text', mimeType: 'text/plain', label: 'SEO description', description: 'The page description for search results.',
  }),
  seoKeywords: () => ({ type: 'text', label: 'SEO keywords', description: 'Optional meta keywords.' }),
};

const DETAIL = {
  regionCode: {
    type: 'text', label: 'Region code', description: 'e.g. AP.', required: true,
  },
  countryCode: {
    type: 'text', label: 'Country code', description: 'e.g. TH.', required: true,
  },
  cityCode: {
    type: 'text', label: 'City code', description: 'The properties service city code, e.g. THBKK.', required: true,
  },
  iataCode: {
    type: 'text', label: 'IATA code', description: 'e.g. BKK.', required: true,
  },
  propertyCode: {
    type: 'text', label: 'Property code', description: 'The properties service property code, e.g. PRPRTY976.', required: true,
  },
  pageName: {
    type: 'text',
    label: 'pageName',
    required: true,
    validationType: 'custom',
    customValidationRegex: '^[a-z0-9]+(-[a-z0-9]+)*$',
    customErrorMessage: 'Lower case letters and digits joined by dashes, e.g. mainland-china or beijing-daxing-international-airport',
    description: 'The last part of the page address: lower-case letters, digits and hyphens.',
  },
  icon: {
    type: 'enumeration',
    label: 'Icon',
    hint: 'select',
    defaultValue: 'none',
    values: [
      { key: 'None', value: 'none' },
      { key: 'Railway lounge', value: 'railway-lounge' },
      { key: 'Airport dining', value: 'airport-dining' },
    ],
    description: 'The badge after the city in the Locations menu.',
  },
  seoImage: {
    type: 'content-reference',
    label: 'SEO image',
    root: '/content/dam/ppl-eds',
    allowedContentTypes: ['image'],
    showThumbnail: true,
    description: 'Optional: the image shown when the page is shared (Facebook, X…), in every language. Empty: the default image.',
  },
  order: {
    type: 'number', label: 'Order', description: 'Optional. Lower numbers come first; without one, items sort by name in each language.',
  },
  active: {
    type: 'boolean', label: 'Active', defaultValue: true, description: 'Off hides this item and everything under it in every language.',
  },
};

/**
 * The five location models (Sites API model definitions) and the tab placeholders each needs.
 * @param {{languages: Object[], modelPrefix: string}} settings languages.json
 * @returns {Object[]} models, each with `tabs`: [{node, label, before}] (not part of the API
 *   request: added to the model's form afterwards, see aem.mjs addTabs)
 */
export function locationModels(settings) {
  const prefix = settings.modelPrefix || 'location-';
  return Object.keys(TEXT_FIELDS).map((level) => {
    const details = [...DETAIL_FIELDS[level], 'order', 'active'].map((name) => ({ name, ...DETAIL[name] }));
    const tabs = [{ node: 'tab-details', label: 'Details', before: details[0].name }];
    const languageFields = [];
    settings.languages.forEach((language) => {
      const suffix = language.fields || '';
      const show = {
        type: 'boolean',
        name: fieldName(SHOW_FIELD, suffix),
        label: 'Show in this language',
        defaultValue: true,
        // (the tab is the short site code; the note names the language in full)
        description: `Off hides this item and everything under it in ${language.languageName || language.tab} only.`,
      };
      tabs.push({ node: `tab-${language.site}`, label: language.tab, before: show.name });
      languageFields.push(show);
      TEXT_FIELDS[level].forEach((name) => {
        const field = { ...TEXT[name](level), name: fieldName(name, suffix) };
        const englishName = !suffix && name === 'displayName' && level !== 'lounge';
        if (englishName) field.required = true;
        else if (suffix) field.description = `${field.description || ''} Empty: the English text is used.`.trim();
        languageFields.push(field);
      });
    });
    const title = level[0].toUpperCase() + level.slice(1);
    return {
      name: `Location: ${title}`,
      technicalName: `${prefix}${level}`,
      description: `One ${level} of the Locations menu: the Details tab for the shared values, one tab per language for its text.`,
      fields: [...details, ...languageFields],
      tabs,
    };
  });
}
