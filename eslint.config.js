import jsdoc from 'eslint-plugin-jsdoc'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['.next/', 'node_modules/', 'next-env.d.ts', 'src/migrations/', 'src/payload-types.ts', 'src/app/(payload)/admin/importMap.js'] },
  ...tseslint.configs.recommended,
  { files: ['src/**/*.{ts,tsx}'], languageOptions: { parserOptions: { projectService: true } }, rules: { '@typescript-eslint/no-floating-promises': 'error' } },
  { files: ['src/store/**/*.ts', 'src/env.ts'], plugins: { jsdoc }, rules: { 'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['FunctionDeclaration', 'ExportNamedDeclaration > VariableDeclaration'] }] } },
)
