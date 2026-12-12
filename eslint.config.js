import { relative } from 'node:path'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import { boundaryError } from './scripts/import-boundaries.mjs'

const imports = {
  create(context) {
    const file = relative(import.meta.dirname, context.filename).replaceAll('\\', '/').slice(4)
    function check(node) {
      const message = boundaryError(file, node.source.value)
      if (message) context.report({ node, message })
    }
    return {
      ImportDeclaration: check,
      'ExportNamedDeclaration[source]': check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType(node) {
        const message = boundaryError(file, node.source?.value ?? node.argument?.value)
        if (message) context.report({ node, message })
      },
    }
  },
}

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/target/**',
    '**/coverage/**', '**/*.min.js', 'src/backend/generated/**', 'src-tauri/gen/**',
    'test-results/**', 'playwright-report/**', '.specify/**', '.agents/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx,js,jsx,mjs,mts}'],
    plugins: { wallet: { rules: { imports } } },
    rules: {
      'wallet/imports': 'error',
      'no-restricted-globals': ['error', 'localStorage', 'sessionStorage', 'indexedDB', 'require'],
      'no-restricted-properties': ['error',
        ...['localStorage', 'sessionStorage', 'indexedDB', 'glob'].map(property => ({ property }))],
      'no-restricted-syntax': ['error', 'TSImportEqualsDeclaration'],
    },
  },
  {
    files: ['src/**/*.{ts,tsx,js,jsx,mjs,mts}'],
    ignores: ['src/backend/native/**'],
    rules: {
      'no-restricted-syntax': ['error', 'TSImportEqualsDeclaration',
        'MemberExpression[property.name=/^__TAURI/]', 'MemberExpression[property.value=/^__TAURI/]'],
    },
  },
  {
    files: ['tests/e2e/**/*.ts'],
    ignores: ['tests/e2e/fixtures.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{
        group: ['playwright', 'playwright/*', '@playwright/test'],
        message: 'Use the network-isolated test and expect exports from fixtures.ts.',
      }] }],
    },
  },
]
