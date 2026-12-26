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

export const moveDriveItem = async (userObject, fromPath, destinationPath) => {
    const {item} = validatePath(userObject, fromPath, 'fromPath');
    validateFolderPath(userObject, destinationPath);
    if (userObject.isSharedFolder(item)) {
        throw new Error('Moving shared folders is not supported');
    }
    if (!userObject.isFolder(item) && !userObject.isFile(item)) {
        throw new Error('fromPath must identify a file or personal folder');
    }
    if (userObject.isFolder(item) && destinationPath.length >= fromPath.length &&
        fromPath.every((segment, index) => destinationPath[index] === segment)) {
        throw new Error('A folder cannot be moved into itself or one of its descendants');
    }
    await runUserObjectOperation(userObject, 'move', [[fromPath.slice()], destinationPath.slice()]);
};

export const deleteDriveFile = async (userObject, path) => {
    const {item} = validatePath(userObject, path, 'path');
    if (!userObject.isFile(item)) {
        throw new Error('path must identify a file');
    }
    await runUserObjectOperation(userObject, 'delete', [[path.slice()]]);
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