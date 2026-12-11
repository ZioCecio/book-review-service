import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    {
        ignores: ['dist/', 'node_modules/', 'drizzle/'],
    },

    js.configs.recommended,

    // Type-aware rules: they catch mistakes such as a forgotten await.
    ...tseslint.configs.recommendedTypeChecked,

    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                },
            ],
        },
    },

    // Config files are not part of the TypeScript project.
    {
        files: ['*.mjs', '*.mts', 'drizzle.config.ts'],
        ...tseslint.configs.disableTypeChecked,
    },
);
