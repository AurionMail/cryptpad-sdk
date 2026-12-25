import globals from 'globals';

export default [{
    files: ['src/index.js', 'test/**/*.js', 'rollup.config.mjs'],
    languageOptions: {
        globals: {
            ...globals.browser,
            ...globals.node,
        },
    },
    rules: {
        'no-undef': 'error',
        'no-unused-vars': 'error',
    },
}];
