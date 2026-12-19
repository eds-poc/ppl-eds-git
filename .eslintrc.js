module.exports = {
  root: true,
  extends: [
    'airbnb-base',
    'plugin:json/recommended',
    'plugin:xwalk/recommended',
  ],
  env: {
    browser: true,
  },
  parser: '@babel/eslint-parser',
  parserOptions: {
    allowImportExportEverywhere: true,
    sourceType: 'module',
    requireConfigFile: false,
  },
  rules: {
    // section settings are section metadata (one row each), not block cells
    'xwalk/max-cells': ['error', { '*': 4, section: 8 }],
    'import/extensions': ['error', { js: 'always' }], // require js file extensions in imports
    'linebreak-style': ['error', 'unix'], // enforce unix linebreaks
    'no-param-reassign': [2, { props: false }], // allow modifying properties of param
    // import cycles: only loops of static imports, which load modules up front in a tangle; a
    // cycle through a dynamic import() loads nothing early, so it isn't one
    'import/no-cycle': ['error', { allowUnsafeDynamicCyclicDependency: true }],
  },
};
