import js from '@eslint/js'
import ts from 'typescript-eslint'

export default ts.config(
  { ignores: ['web/dist/**', 'node_modules/**', 'docs/**', '.superpowers/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.mjs', '*.config.js', 'eslint.config.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  {
    // e2e drives Node (fetch/timers) AND browser code inside page.evaluate
    files: ['e2e/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly', console: 'readonly', fetch: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', URL: 'readonly',
        requestAnimationFrame: 'readonly', navigator: 'readonly',
        localStorage: 'readonly', document: 'readonly', window: 'readonly',
      },
    },
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  {
    files: ['server/**/*.ts'],
    ignores: ['server/prefs.ts', 'server/**/*.test.ts'],
    rules: {
      // S-52: the server's only fs writes live in prefs.ts (jailed to
      // ~/.config/home-base/cockpit). Everything else reads only.
      'no-restricted-imports': [
        'error',
        {
          paths: ['node:fs', 'node:fs/promises', 'fs', 'fs/promises'].map(name => ({
            name,
            importNames: [
              'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync',
              'mkdir', 'mkdirSync', 'rm', 'rmSync', 'rmdir', 'rmdirSync',
              'unlink', 'unlinkSync', 'rename', 'renameSync',
              'createWriteStream', 'cp', 'cpSync', 'copyFile', 'copyFileSync',
            ],
            message: 'fs writes belong in server/prefs.ts only (S-52)',
          })),
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'fs', property: 'writeFile' },
        { object: 'fs', property: 'writeFileSync' },
        { object: 'fs', property: 'appendFile' },
        { object: 'fs', property: 'appendFileSync' },
        { object: 'fs', property: 'mkdir' },
        { object: 'fs', property: 'mkdirSync' },
        { object: 'fs', property: 'rm' },
        { object: 'fs', property: 'rmSync' },
        { object: 'fs', property: 'unlink' },
        { object: 'fs', property: 'unlinkSync' },
        { object: 'fsp', property: 'writeFile' },
        { object: 'fsp', property: 'appendFile' },
        { object: 'fsp', property: 'mkdir' },
        { object: 'fsp', property: 'rm' },
        { object: 'fsp', property: 'unlink' },
      ],
    },
  },
)
