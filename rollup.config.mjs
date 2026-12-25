import commonjs from '@rollup/plugin-commonjs';
import {nodeResolve} from '@rollup/plugin-node-resolve';

const plugins = [
    nodeResolve({browser: true, preferBuiltins: false}),
    commonjs({ignore: ['crypto', 'node:http', 'node:https']}),
    {
        name: 'trim-bundle-trailing-whitespace',
        renderChunk(code, _chunk, outputOptions) {
            if (outputOptions.format !== 'iife') { return null; }
            return code.replace(/[ \t]+$/gm, '');
        },
    },
];

export default {
    input: 'src/index.js',
    plugins,
    output: [
        {
            file: 'dist/cryptpad-browser-sdk.js',
            format: 'es',
            sourcemap: true,
        },
        {
            file: 'dist/cryptpad-browser-sdk.umd.js',
            format: 'iife',
            name: 'CryptPadBrowserSDK',
        },
    ],
};
