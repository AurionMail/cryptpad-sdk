import Hash from './vendor/cryptpad/common/common-hash.js';
import Util from './vendor/cryptpad/common/common-util.js';

const toError = err => {
    if (err instanceof Error) { return err; }
    return new Error(typeof err === 'string' ? err : JSON.stringify(err));
};

const requireString = (value, name) => {
    if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(name + ' must be a non-empty string');
    }
    return value.trim();
};

const requireSigningPublicKey = value => {
    const key = requireString(value, 'publicKey');
    let decoded;
    try {
        decoded = Util.decodeBase64(key);
    } catch (err) {
        throw new TypeError('publicKey must be a 32-byte base64 Ed25519 public key', {cause: err});
    }
    if (decoded.length !== 32) {
        throw new TypeError('publicKey must be a 32-byte base64 Ed25519 public key');
    }
    return key;
};

const request = (pinpad, cmd, data = {}) => new Promise((resolve, reject) => {
    pinpad.adminRpc({cmd, data}, (err, response) => {
        if (err) { return reject(toError(err)); }
        if (response?.error) { return reject(toError(response.error)); }
        resolve(response);
    });
});

export const createAdminApi = (pinpad, origin, assertOpen) => {
    const listCustomStoragePlans = async () => {
        assertOpen();
        const response = await request(pinpad, 'GET_LIMITS');
        const plans = Array.isArray(response) ? response[0] : undefined;
        if (!plans || typeof plans !== 'object' || Array.isArray(plans)) {
            throw new Error('CryptPad returned an invalid storage-plan list');
        }
        return plans;
    };

    return {
        listCustomStoragePlans,
        async getCustomStoragePlan(accountKey) {
            assertOpen();
            const key = requireString(accountKey, 'accountKey');
            const plans = await listCustomStoragePlans();
            return Object.prototype.hasOwnProperty.call(plans, key) ? plans[key] : undefined;
        },

        async setCustomStoragePlan(accountKey, {limitBytes, note = ''} = {}) {
            assertOpen();
            const key = requireString(accountKey, 'accountKey');
            if (!Number.isSafeInteger(limitBytes) || limitBytes < 0) {
                throw new TypeError('limitBytes must be a non-negative safe integer');
            }
            if (typeof note !== 'string') {
                throw new TypeError('note must be a string');
            }
            await request(pinpad, 'ADMIN_DECREE', [
                'SET_QUOTA',
                [key, {limit: limitBytes, note: note.trim(), plan: 'custom'}],
            ]);
        },

        async removeCustomStoragePlan(accountKey) {
            assertOpen();
            const key = requireString(accountKey, 'accountKey');
            await request(pinpad, 'ADMIN_DECREE', ['RM_QUOTA', [key]]);
        },

        async promoteToAdmin({username, publicKey} = {}) {
            assertOpen();
            const name = requireString(username, 'username');
            const key = requireSigningPublicKey(publicKey);
            const serializedKey = Hash.getPublicSigningKeyString(origin, name, key);
            await request(pinpad, 'ADMIN_DECREE', ['ADD_ADMIN_KEY', [serializedKey]]);
        },

        async removeAdmin(publicKey) {
            assertOpen();
            const key = requireSigningPublicKey(publicKey);
            await request(pinpad, 'ADMIN_DECREE', ['RM_ADMIN_KEY', [key]]);
        },
    };
};