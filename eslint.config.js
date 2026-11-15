// Configuração do ESLint para todo o código TypeScript/JavaScript do monorepo.
// O firmware (C++) tem os próprios avisos do compilador (-Wall -Wextra).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.pio/**',
      'firmware/**',
      'tools/pixel/out/**',
      'tools/bancada/**',
      'hardware/**',
      'apps/android/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'apps/api/drizzle/**',
      '**/.sim-data/**',
      '**/data/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // scripts Node (ferramentas, configurações)
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // ferramentas de fidelidade visual: Node, mas com callbacks de page.evaluate() que rodam no navegador
    files: ['tools/pixel/scripts/**/*.mjs', 'apps/web/scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    // As duas regras clássicas dos hooks (o painel não usa o React Compiler).
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['apps/web/public/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
);
