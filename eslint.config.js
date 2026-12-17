const nextCoreWebVitals = require('eslint-config-next/core-web-vitals'); // eslint-disable-line @typescript-eslint/no-require-imports

module.exports = [
  ...nextCoreWebVitals,
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'dist/**',
      'build/**',
      '*.config.js',
      'next-env.d.ts',
    ],
  },
];

