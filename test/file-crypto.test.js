import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const FileCrypto = require('../src/vendor/cryptpad/file/file-crypto.js');
const nacl = require('tweetnacl/nacl-fast.js');

const getEncryptedSize = async (data, metadata, key) => {
    const next = FileCrypto.encrypt(data, metadata, key);
    let size = 0;
    while (true) {
        const chunk = await new Promise((resolve, reject) => {
            next((err, result) => {
                if (err) { return reject(new Error(err)); }
                resolve(result);
            });
        });
        if (!chunk) { return size; }
        size += chunk.length;
    }
};

test('encrypted-size estimate matches actual empty-file ciphertext', async () => {
    const data = new Uint8Array();
    const metadata = {name: 'empty.txt', type: 'text/plain'};
    const expected = FileCrypto.computeEncryptedSize(data.length, metadata) + 16;
    assert.equal(await getEncryptedSize(data, metadata, nacl.randomBytes(32)), expected);
});

test('encrypted-size estimate matches ciphertext across data chunks', async () => {
    const data = nacl.randomBytes(128 * 1024 + 3);
    const metadata = {name: 'chunked.bin', type: 'application/octet-stream'};
    const expected = FileCrypto.computeEncryptedSize(data.length, metadata);
    assert.equal(await getEncryptedSize(data, metadata, nacl.randomBytes(32)), expected);
});
