import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // Accidental tsc emit lands next to the TypeScript sources. Lint the sources only.
  globalIgnores(['dist', '**/*.js']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // The React Compiler is not enabled. These rules reject patterns this app
      // uses on purpose: refs updated during render to drop a session cache,
      // and effects that copy props into dialog state.
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/immutability': 'off',
      'react-refresh/only-export-components': [
        'error',
        {
          allowConstantExport: true,
          allowCompoundComponents: true,
          allowExportNames: ['useWorkspace', 'useOptionalWorkspace', 'useDomainPresentation', 'useDomainText'],
        },
      ],
    },
  },
  {
    // Keep the backdrop-dismissal policy consistent in new application dialogs.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/shared/ModalDialog.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [
          { name: '@mui/material', importNames: ['Dialog'], message: 'Use shared/ModalDialog instead.' },
          { name: '@mui/material/Dialog', message: 'Use shared/ModalDialog instead.' },
        ],
      }],
    },
  },
])
