import Listmap from 'chainpad-listmap';
import ChainPad from 'chainpad';
import Crypto from 'chainpad-crypto';
import nacl from 'tweetnacl/nacl-fast.js';
import Credential from './vendor/cryptpad/common/common-credential.js';
import Hash from './vendor/cryptpad/common/common-hash.js';
import Constants from './vendor/cryptpad/common/common-constants.js';
import NetworkConfig from './vendor/cryptpad/common/network-config.js';
import Pinpad from './vendor/cryptpad/common/pinpad.js';
import Realtime from './vendor/cryptpad/common/common-realtime.js';
import UserObject from './vendor/cryptpad/common/user-object.js';
import Util from './vendor/cryptpad/common/common-util.js';
import Block from './vendor/cryptpad/common/outer/login-block.js';
import FileCrypto from './vendor/cryptpad/file/file-crypto.js';
import {resolveDriveFolderPath} from './drive-path.js';
import {createAdminApi} from './admin-api.js';
import {
    createDriveFolder,
    deleteDriveItems,
    downloadDriveFile,
    moveDriveItem,
    renameDriveItem,
    trashDriveItems,
} from './drive-items.js';

const requiredBytes = 192;

const promiseCall = (fn, context, args) => new Promise((resolve, reject) => {
    fn.apply(context, args.concat((err, result) => {
        if (err) { return reject(new Error(typeof err === 'string' ? err : JSON.stringify(err))); }
        resolve(result);
    }));
});

const deriveBytes = (username, password) => new Promise(resolve => {
    Credential.deriveFromPassphrase(username, password, requiredBytes, resolve);
});

const allocateAccount = bytes => {
    const consume = Credential.dispenser(bytes);
    const encryptionSeed = consume(18);
    const channelSeed = consume(16);
    const curveSeed = consume(32);
    const curvePair = nacl.box.keyPair.fromSecretKey(new Uint8Array(curveSeed));
    const edSeed = consume(32);
    const blockKeys = Block.genkeys(new Uint8Array(consume(64)));
    const signingPair = nacl.sign.keyPair.fromSeed(new Uint8Array(edSeed));
    const keys = Crypto.createEditCryptor(null, encryptionSeed);
    keys.editKeyStr = keys.editKeyStr.replace(/\//g, '-');
    const channelHex = Util.uint8ArrayToHex(channelSeed);
    const channel64 = Util.hexToBase64(channelHex);

    return {
        blockKeys,
        channelHex,
        curvePrivate: Util.encodeBase64(curvePair.secretKey),
        curvePublic: Util.encodeBase64(curvePair.publicKey),
        edPrivate: Util.encodeBase64(signingPair.secretKey),
        edPublic: Util.encodeBase64(signingPair.publicKey),
        keys,
        userHash: '/1/edit/' + [channel64, keys.editKeyStr].join('/') + '/',
    };
};

const getLoginOptions = (blockInfo, allocated) => {
    if (!blockInfo) {
        return {
            channelHex: allocated.channelHex,
            keys: allocated.keys,
            edPublic: allocated.edPublic,
            userHash: allocated.userHash,
        };
    }
    const parsed = Hash.getSecrets('pad', blockInfo.User_hash);
    return {
        channelHex: parsed.channel,
        keys: parsed.keys,
        edPublic: blockInfo.edPublic,
        userHash: blockInfo.User_hash,
    };
};

const connectAccountChannel = (loginOptions, websocketUrl) => new Promise((resolve, reject) => {
    const realtime = Listmap.create({
        websocketURL: websocketUrl,
        channel: loginOptions.channelHex,
        data: {},
        validateKey: loginOptions.keys.validateKey,
        crypto: Crypto.createEncryptor(loginOptions.keys),
        logLevel: 1,
        classic: true,
        ChainPad,
        owners: [loginOptions.edPublic],
    });
    let settled = false;
    const finish = (err, value) => {
        if (settled) { return; }
        settled = true;
        if (err) {
            realtime.network?.disconnect();
            reject(err instanceof Error ? err : new Error(String(err)));
            return;
        }
        resolve(value);
    };
    realtime.proxy.on('ready', () => setTimeout(() => finish(null, realtime), 0))
        .on('error', info => finish(info.type || info.error || 'E_ACCOUNT_LOAD'))
        .on('disconnect', () => finish('E_DISCONNECT'));
});

const readAccountBlock = async (url, sessionToken, blockKeys) => {
    const headers = {};
    if (sessionToken) { headers.authorization = 'Bearer ' + sessionToken; }
    const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers,
    });
    if (response.status === 404) {
        const error = await response.json().catch(() => undefined);
        if (error?.reason) { throw new Error('Account block unavailable: ' + error.reason); }
        return undefined;
    }
    if (!response.ok) {
        if (response.status === 401) {
            throw new Error(sessionToken ? 'Session token rejected or expired' :
                'This account requires a session token');
        }
        throw new Error('Unable to retrieve account block (HTTP ' + response.status + ')');
    }
    const encrypted = new Uint8Array(await response.arrayBuffer());
    const block = Block.decrypt(encrypted, blockKeys);
    if (!block || typeof block.User_hash !== 'string') {
        throw new Error('Invalid or undecryptable account block');
    }
    return block;
};

const command = async (origin, keyPair, payload) => {
    const endpoint = new URL('/api/auth/', origin);
    const request = JSON.parse(JSON.stringify(payload));
    request.publicKey = Util.encodeBase64(keyPair.publicKey);
    request.nonce = Util.encodeBase64(nacl.randomBytes(24));

    const post = async data => {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(data),
        });
        const body = await response.json();
        if (!response.ok) { throw new Error(body.error || 'CryptPad command rejected'); }
        return body;
    };

    const challenge = await post(request);
    if (!challenge.date || !challenge.txid) {
        throw new Error('CryptPad returned an invalid command challenge');
    }
    const signedRequest = Object.assign({}, request, {
        txid: challenge.txid,
        date: challenge.date,
    });
    const signature = nacl.sign.detached(
        Util.decodeUTF8(JSON.stringify(signedRequest)),
        keyPair.secretKey
    );
    return post({
        sig: Util.encodeBase64(signature),
        txid: challenge.txid,
    });
};

const getBlockUrl = (origin, keys, fileHost) => {
    const key = Util.encodeBase64(keys.sign.publicKey).replace(/\//g, '-');
    return new URL('/block/' + key.slice(0, 2) + '/' + key, fileHost || origin).href;
};

const clone = value => JSON.parse(JSON.stringify(value));

const connect = async (config, credentials, allowEmptyPassword) => {
    const username = credentials.username;
    const password = credentials.password;
    const token = credentials.sessionToken;
    if (typeof username !== 'string' || !username.trim()) {
        throw new Error('A username is required');
    }
    if (typeof password !== 'string' || (!password && !allowEmptyPassword)) {
        throw new Error('A CryptPad password is required');
    }
    if (token && typeof token !== 'string') {
        throw new Error('sessionToken must be a bearer token string');
    }

    const serverUrl = new URL(config.serverUrl);
    if (!['http:', 'https:'].includes(serverUrl.protocol)) {
        throw new Error('serverUrl must use HTTP or HTTPS');
    }
    const origin = serverUrl.origin;
    const fileHost = config.fileHost ? new URL(config.fileHost).origin : undefined;
    const loginSalt = credentials.loginSalt ?? config.loginSalt ?? '';
    if (typeof loginSalt !== 'string') { throw new Error('loginSalt must be a string'); }
    Credential.setCustomize({AppConfig: {loginSalt}});
    const allocated = allocateAccount(await deriveBytes(username.trim().toLowerCase(), password));
    const blockUrl = getBlockUrl(origin, allocated.blockKeys, fileHost);
    const blockInfo = await readAccountBlock(blockUrl, token, allocated.blockKeys);
    const loginOptions = getLoginOptions(blockInfo, allocated);
    NetworkConfig.setCustomize({ApiConfig: {websocketPath: config.websocketPath}});
    const websocketUrl = config.websocketUrl || NetworkConfig.getWebsocketURL(origin);
    const accountRealtime = await connectAccountChannel(loginOptions, websocketUrl);
    const accountProxy = accountRealtime.proxy;
    const hasAccountData = Object.keys(accountProxy).some(key => key !== '_events' && key !== 'on');
    if (!hasAccountData) {
        accountRealtime.network?.disconnect();
        throw new Error('No account found for these credentials');
    }
    if (!blockInfo && accountProxy[Constants.deprecatedKey]) {
        accountRealtime.network?.disconnect();
        throw new Error('This legacy account has been deprecated');
    }

    const driveProxy = accountProxy.drive || accountProxy;
    if (driveProxy.hash) {
        accountRealtime.network?.disconnect();
        throw new Error('Separate drive channels are not supported yet');
    }
    const signingKeys = {
        edPrivate: accountProxy.edPrivate || allocated.edPrivate,
        edPublic: accountProxy.edPublic || blockInfo?.edPublic || allocated.edPublic,
    };
    if (!signingKeys.edPrivate || !signingKeys.edPublic) {
        accountRealtime.network?.disconnect();
        throw new Error('Account signing keys are unavailable');
    }
    if (Hash.getSignPublicFromPrivate(signingKeys.edPrivate) !== signingKeys.edPublic) {
        accountRealtime.network?.disconnect();
        throw new Error('Account signing keys do not match');
    }
    const pinpad = await promiseCall(Pinpad.create, Pinpad, [accountRealtime.network, signingKeys])
        .catch(err => {
            accountRealtime.network?.disconnect();
            throw err;
        });
    const userObject = UserObject.init(driveProxy, {
        loggedIn: true,
        outer: true,
        edPublic: signingKeys.edPublic,
    });
    userObject.fixFiles();

    let closed = false;
    const assertOpen = () => {
        if (closed) { throw new Error('SDK session is closed'); }
    };
    const syncDrive = () => new Promise(resolve => {
        Realtime.whenRealtimeSyncs(accountRealtime.realtime, resolve);
    });

    return {
        admin: createAdminApi(pinpad, origin, assertOpen),
        getDriveTree() {
            assertOpen();
            return clone(driveProxy);
        },
        async createFolder(path, name) {
            assertOpen();
            const newPath = await createDriveFolder(userObject, path, name);
            await syncDrive();
            return newPath;
        },
        async moveItem(fromPaths, destinationPath) {
            assertOpen();
            await moveDriveItem(userObject, fromPaths, destinationPath);
            await syncDrive();
        },
        async trashItem(paths) {
            assertOpen();
            await trashDriveItems(userObject, paths);
            await syncDrive();
        },
        async renameFile(path, newName) {
            assertOpen();
            await renameDriveItem(userObject, path, newName);
            await syncDrive();
        },
        async deleteFile(paths) {
            assertOpen();
            await deleteDriveItems(userObject, paths);
            await syncDrive();
        },
        async downloadFile(path) {
            assertOpen();
            return downloadDriveFile(userObject, path, origin, fileHost);
        },
        async uploadFile(file, uploadOptions = {}) {
            assertOpen();
            const drivePath = resolveDriveFolderPath(userObject, uploadOptions.path);
            if (!file || typeof file.arrayBuffer !== 'function') {
                throw new Error('file must be a browser File or Blob');
            }
            const data = new Uint8Array(await file.arrayBuffer());
            const metadata = {
                name: uploadOptions.name || file.name || 'file',
                type: file.type || 'application/octet-stream',
                size: data.length,
                owners: [signingKeys.edPublic],
            };
            const hash = Hash.createRandomHash('file');
            const secret = Hash.getSecrets('file', hash);
            const id = secret.channel;
            const size = FileCrypto.computeEncryptedSize(data.length, metadata) +
                (data.length ? 0 : 16);
            const pending = await promiseCall(pinpad.uploadStatus, pinpad, [{id, size}]);
            if (pending) {
                const cancel = uploadOptions.onPending &&
                    await uploadOptions.onPending({id, size});
                if (!cancel) { throw new Error('An upload for this file is already pending'); }
                await promiseCall(pinpad.uploadCancel, pinpad, [{id, size}]);
            }

            const keyPair = {
                publicKey: Util.decodeBase64(signingKeys.edPublic),
                secretKey: Util.decodeBase64(signingKeys.edPrivate),
            };
            const uploadAuth = await command(origin, keyPair, {command: 'UPLOAD_COOKIE', id});
            let cookie = uploadAuth?.cookie;
            if (!cookie) { throw new Error('The server did not issue an upload cookie'); }

            const uploadOrigin = fileHost || origin;
            const uploadUrl = new URL('/upload-blob/' + id.slice(0, 2) + '/' + id, uploadOrigin);
            const nextChunk = FileCrypto.encrypt(data, metadata, secret.keys.cryptKey);
            let sent = 0;
            while (true) {
                const chunk = await new Promise((resolve, reject) => {
                    nextChunk((err, result) => {
                        if (err) { return reject(new Error(err)); }
                        resolve(result);
                    });
                });
                if (!chunk) { break; }
                const signature = Util.encodeBase64(
                    nacl.sign(Util.decodeUTF8(cookie), keyPair.secretKey)
                );
                const response = await fetch(uploadUrl, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        chunk: Util.encodeBase64(chunk),
                        sig: signature,
                        edPublic: signingKeys.edPublic,
                    }),
                });
                const body = await response.json();
                if (!response.ok || !body || body.error) {
                    throw new Error(body?.error || 'File upload failed (HTTP ' + response.status + ')');
                }
                if (typeof body.cookie !== 'string' || !body.cookie) {
                    throw new Error('The server returned an invalid upload cookie');
                }
                cookie = body.cookie;
                sent += chunk.length;
                uploadOptions.onProgress?.(Math.min(100, sent / size * 100));
            }

            await promiseCall(pinpad.ownedUploadComplete, pinpad, [id]);
            const href = '/file/#' + hash;
            const entry = {
                title: metadata.name,
                href,
                channel: id,
                owners: metadata.owners,
                fileType: metadata.type,
            };
            const entryId = await promiseCall(userObject.pushData, userObject, [entry]);
            userObject.add(entryId, drivePath);
            await syncDrive();
            return {id: entryId, channel: id, href, metadata};
        },
        close() {
            if (closed) { return; }
            closed = true;
            pinpad.destroy();
            accountRealtime.network?.disconnect();
        },
    };
};

export const createCryptPadSDK = (configuration = {}) => {
    if (typeof configuration.serverUrl !== 'string') {
        throw new Error('serverUrl is required');
    }
    const config = Object.assign({}, configuration);
    return {
        connect(credentials = {}) {
            return connect(config, credentials, false);
        },
        connectWithSSO(credentials = {}) {
            if (!credentials.seed) { throw new Error('An SSO seed is required'); }
            return connect(config, {
                username: credentials.seed,
                password: credentials.password === undefined ? '' : credentials.password,
                sessionToken: credentials.sessionToken,
                loginSalt: credentials.loginSalt,
            }, true);
        },
    };
};