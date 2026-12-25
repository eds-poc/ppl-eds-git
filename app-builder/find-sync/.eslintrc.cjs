// The App Builder app runs on Node (Adobe I/O Runtime), not in the browser: .mjs modules, the
// shared sync code from tools/find-sync, and App Builder packages installed only on deploy.
module.exports = {
  env: { browser: false, node: true },
  rules: {
    'import/extensions': ['error', 'ignorePackages', { js: 'always', mjs: 'always', json: 'always' }],
    'import/no-relative-packages': 'off',
    'import/no-unresolved': ['error', { ignore: ['^@adobe/aio-sdk$', '^openwhisk$'] }],
  },
};
