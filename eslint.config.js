import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-check', 'node_modules', 'shots'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
  {
    files: ['scripts/**'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', setTimeout: 'readonly', window: 'readonly', document: 'readonly', URL: 'readonly' } },
  },
  {
    // The simulation must stay deterministic and know nothing about rendering or UI.
    files: ['src/sim/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['three', '../render/*', '../ui/*', '../skins/*', '../audio/*'] }],
      'no-restricted-properties': ['error',
        ...['random', 'sin', 'cos', 'tan', 'atan', 'atan2', 'asin', 'acos', 'exp', 'log', 'pow'].map((property) => ({
          object: 'Math', property, message: 'Results differ between browsers. Use src/sim/dmath.ts.',
        }))],
    },
  },
);
