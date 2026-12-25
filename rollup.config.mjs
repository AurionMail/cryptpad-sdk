import commonjs from '@rollup/plugin-commonjs';
import {nodeResolve} from '@rollup/plugin-node-resolve';

const CRYPTO_REQUIRE_LINE_RE = /^([ \t]*)(crypto\s*=\s*require\((['"])(?:node:)?crypto\3\)\s*;)/gm;

const plugins = [
    nodeResolve({browser: true, preferBuiltins: false}),
    commonjs({ignore: ['crypto', 'node:http', 'node:https']}),
    {
        name: 'comment-out-crypto-require',
        renderChunk(code) {
            if (!code.includes('crypto')) { return null; }//remove crypto = require('crypto'); to avoid issues when importing in browser project.
            const updated = code.replace(CRYPTO_REQUIRE_LINE_RE, '$1// $2');
            return updated === code ? null : {code: updated, map: null};
        },
    },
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