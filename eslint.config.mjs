import tseslint from 'typescript-eslint'
export default [
  ...tseslint.configs.recommended,
  { ignores: ['dist/**', '.astro/**', 'node_modules/**'] },
  {
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
]
