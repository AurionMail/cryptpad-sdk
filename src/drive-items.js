import Hash from './vendor/cryptpad/common/common-hash.js';
import FileCrypto from './vendor/cryptpad/file/file-crypto.js';

const validatePath = (userObject, path, label) => {
    if (!Array.isArray(path) || path.length < 2 ||
        path[0] !== userObject.ROOT ||
        path.some(segment => typeof segment !== 'string' || !segment)) {
        throw new TypeError(label + ' must be a drive path array starting with "root"');
    }

    let parent = userObject.find([userObject.ROOT]);
    for (const segment of path.slice(1, -1)) {
        if (!userObject.isFolder(parent) || userObject.isSharedFolder(parent) ||
            !Object.prototype.hasOwnProperty.call(parent, segment)) {
            throw new Error(label + ' contains a missing or unsupported folder: ' + segment);
        }
        parent = parent[segment];
    }
    if (!userObject.isFolder(parent) || userObject.isSharedFolder(parent) ||
        !Object.prototype.hasOwnProperty.call(parent, path[path.length - 1])) {
        throw new Error(label + ' does not identify an item in an existing personal folder');
    }

    return {parent, item: parent[path[path.length - 1]]};
};

const validateFolderPath = (userObject, path) => {
    if (!Array.isArray(path) || path.length < 1 ||
        path[0] !== userObject.ROOT ||
        path.some(segment => typeof segment !== 'string' || !segment)) {
        throw new TypeError('destinationPath must be a drive folder path starting with "root"');
    }
    let folder = userObject.find([userObject.ROOT]);
    for (const segment of path.slice(1)) {
        if (!userObject.isFolder(folder) || userObject.isSharedFolder(folder) ||
            !Object.prototype.hasOwnProperty.call(folder, segment)) {
            throw new Error('destinationPath contains a missing or unsupported folder: ' + segment);
        }
        folder = folder[segment];
    }
    if (!userObject.isFolder(folder) || userObject.isSharedFolder(folder)) {
        throw new Error('destinationPath must identify a personal drive folder');
    }
    return folder;
};

const runUserObjectOperation = (userObject, method, args) => new Promise((resolve, reject) => {
    userObject[method](...args, err => {
        if (err) {
            const message = err instanceof Error ? err.message :
                typeof err === 'string' ? err : err.error || JSON.stringify(err);
            return reject(new Error(message));
        }
        resolve();
    });
});

// A trash path mirrors the tree: ['trash', name, index, 'element', ...children].
const validateTrashPath = (userObject, path, label) => {
    const invalid = () => new Error(label + ' does not identify an item in the trash; ' +
        'expected [\'trash\', name, index, \'element\', ...]');
    const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
    const normalized = path.map((segment, i) =>
        i === 2 && Number.isInteger(segment) ? String(segment) : segment);
    const [, name, index, element, ...children] = normalized;
    if (normalized.some(segment => typeof segment !== 'string' || !segment) ||
        element !== 'element' || !/^(0|[1-9]\d*)$/.test(index)) {
        throw invalid();
    }
    const trash = userObject.find([userObject.TRASH]);
    if (!has(trash, name) || !has(trash[name], index)) { throw invalid(); }
    let item = trash[name][index].element;
    for (const segment of children) {
        if (!userObject.isFolder(item) || userObject.isSharedFolder(item) || !has(item, segment)) {
            throw invalid();
        }
        item = item[segment];
    }
    return {path: normalized, item};
};

// CryptPad leaves empty lists behind when the last entry of a name is removed.
const removeEmptyTrashEntries = userObject => {
    const trash = userObject.find([userObject.TRASH]);
    for (const name of Object.keys(trash)) {
        if (Array.isArray(trash[name]) && !trash[name].length) { delete trash[name]; }
    }
};

// Accepts either one path (string[]) or a list of paths (string[][]).
const toPathList = (paths, label) => {
    if (!Array.isArray(paths) || !paths.some(Array.isArray)) {
        return [{path: paths, label}];
    }
    if (!paths.every(Array.isArray)) {
        throw new TypeError(label + ' must be a single path or an array of paths, not a mix of both');
    }
    return paths.map((path, index) => ({path, label: label + '[' + index + ']'}));
};

const isInside = (path, folderPath) => path.length > folderPath.length &&
    folderPath.every((segment, index) => path[index] === segment);

// Validate every path before anything is modified.
const resolveItems = (userObject, paths, label) => toPathList(paths, label).map(entry => {
    const inTrash = Array.isArray(entry.path) && entry.path[0] === userObject.TRASH;
    const {path, item} = inTrash ?
        validateTrashPath(userObject, entry.path, entry.label) :
        {path: entry.path, ...validatePath(userObject, entry.path, entry.label)};
    if (userObject.isSharedFolder(item)) {
        throw new Error(entry.label + ': shared folders are not supported');
    }
    const isFolder = userObject.isFolder(item);
    if (!isFolder && !userObject.isFile(item)) {
        throw new Error(entry.label + ' must identify a file or personal folder');
    }
    return {path: path.slice(), label: entry.label, item, isFolder, inTrash};
});

// Drop duplicates, and items already carried by a selected parent folder.
const pruneItems = items => {
    const unique = new Map(items.map(entry => [JSON.stringify(entry.path), entry]));
    const list = Array.from(unique.values());
    return list.filter(entry => !list.some(other =>
        other.isFolder && isInside(entry.path, other.path)));
};

const sendToTrash = async (userObject, items) => {
    const trashed = items.find(entry => entry.inTrash);
    if (trashed) { throw new Error(trashed.label + ' is already in the trash'); }
    await runUserObjectOperation(userObject, 'move',
        [pruneItems(items).map(entry => entry.path), [userObject.TRASH]]);
};

export const trashDriveItems = async (userObject, paths) => {
    await sendToTrash(userObject, resolveItems(userObject, paths, 'path'));
};

export const moveDriveItem = async (userObject, fromPaths, destinationPath) => {
    const items = resolveItems(userObject, fromPaths, 'fromPath');
    if (Array.isArray(destinationPath) && destinationPath.length === 1 &&
        destinationPath[0] === userObject.TRASH) {
        return sendToTrash(userObject, items);
    }
    const destination = validateFolderPath(userObject, destinationPath);
    for (const {path, isFolder} of items) {
        if (isFolder && (isInside(destinationPath, path) ||
            userObject.comparePath(destinationPath, path))) {
            throw new Error('A folder cannot be moved into itself or one of its descendants');
        }
    }
    const moving = pruneItems(items).filter(({path}) =>
        !userObject.comparePath(path.slice(0, -1), destinationPath));
    if (!moving.length) { return; }

    // Files get a new unique key in the destination, but folders keep their name.
    const folderNames = new Set();
    for (const {path, isFolder} of moving) {
        if (!isFolder) { continue; }
        const name = path[0] === userObject.TRASH && path.length === 4 ?
            path[1] : path[path.length - 1];
        if (folderNames.has(name) || Object.prototype.hasOwnProperty.call(destination, name)) {
            throw new Error('A folder or item named "' + name + '" already exists in the destination');
        }
        folderNames.add(name);
    }
    await runUserObjectOperation(userObject, 'move',
        [moving.map(entry => entry.path), destinationPath.slice()]);
    removeEmptyTrashEntries(userObject);
};

export const deleteDriveItems = async (userObject, paths) => {
    const items = resolveItems(userObject, paths, 'path');
    for (const {item, isFolder, label} of items) {
        if (isFolder && userObject.hasSubSharedFolder(item)) {
            throw new Error(label + ': folders containing shared folders cannot be deleted');
        }
    }
    await runUserObjectOperation(userObject, 'delete',
        [pruneItems(items).map(entry => entry.path)]);
    removeEmptyTrashEntries(userObject);
};

export const renameDriveItem = async (userObject, path, newName) => {
    const {item} = validatePath(userObject, path, 'path');
    if (userObject.isSharedFolder(item)) {
        throw new Error('Renaming shared folders is not supported');
    }
    const isFolder = userObject.isFolder(item);
    if (!isFolder && !userObject.isFile(item)) {
        throw new Error('path must identify a file or personal folder');
    }
    if (typeof newName !== 'string' || !newName.trim()) {
        throw new TypeError('newName must be a non-empty string');
    }
    // CryptPad's rename never calls back when the name is unchanged.
    const currentName = isFolder ? path[path.length - 1] :
        userObject.isStaticFile(item) ? userObject.getFileData(item).name :
            userObject.getTitle(item, 'name');
    if (currentName === newName) { return; }
    await runUserObjectOperation(userObject, 'rename', [path.slice(), newName]);
};

export const createDriveFolder = async (userObject, path, name) => {
    validateFolderPath(userObject, path);
    if (typeof name !== 'string' || !name.trim()) {
        throw new TypeError('name must be a non-empty string');
    }

    return new Promise((resolve, reject) => {
        userObject.addFolder(path.slice(), name, result => {
            if (result?.error) {
                const message = result.message || result.error;
                return reject(new Error(message));
            }
            if (!Array.isArray(result?.newPath)) {
                return reject(new Error('CryptPad did not return the created folder path'));
            }
            resolve(result.newPath.slice());
        });
    });
};

export const downloadDriveFile = async (userObject, path, origin, fileHost) => {
    const {item} = validatePath(userObject, path, 'path');
    if (!userObject.isFile(item)) {
        throw new Error('path must identify a file');
    }

    const fileData = userObject.getFileData(item);
    const href = fileData && userObject.getHref(fileData);
    const parsed = Hash.parsePadUrl(href);
    if (parsed.type !== 'file' || !parsed.hash) {
        throw new Error('The drive item does not contain a valid CryptPad file link');
    }
    const secret = Hash.getSecrets('file', parsed.hash);
    if (!secret?.channel || !secret.keys?.cryptKey) {
        throw new Error('Unable to derive the CryptPad file decryption key');
    }

    const url = new URL(Hash.getBlobPathFromHex(secret.channel), fileHost || origin);
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error('File download failed (HTTP ' + response.status + ')');
    }
    const encrypted = new Uint8Array(await response.arrayBuffer());
    const decrypted = await new Promise((resolve, reject) => {
        FileCrypto.decrypt(encrypted, secret.keys.cryptKey, (err, result) => {
            if (err) { return reject(new Error('Unable to decrypt CryptPad file: ' + err)); }
            resolve(result);
        });
    });

    const name = fileData.filename || decrypted.metadata.name || fileData.title || path[path.length - 1];
    const type = decrypted.metadata.type || fileData.fileType || 'application/octet-stream';
    return new File([decrypted.content], name, {type});
};