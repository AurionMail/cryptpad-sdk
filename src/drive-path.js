export const resolveDriveFolderPath = (userObject, path) => {
    if (path === undefined) { return [userObject.ROOT]; }
    if (!Array.isArray(path) || path.some(segment => typeof segment !== 'string' || !segment)) {
        throw new TypeError('path must be an array of non-empty folder names');
    }

    const resolvedPath = [userObject.ROOT];
    for (const segment of path) {
        const parent = userObject.find(resolvedPath);
        if (!userObject.isFolder(parent) || userObject.isSharedFolder(parent)) {
            throw new Error('Upload path does not point to a personal drive folder');
        }
        if (!Object.prototype.hasOwnProperty.call(parent, segment)) {
            throw new Error('Upload folder not found: ' + segment);
        }
        const folder = parent[segment];
        if (!userObject.isFolder(folder) || userObject.isSharedFolder(folder)) {
            throw new Error('Upload path segment is not a personal drive folder: ' + segment);
        }
        resolvedPath.push(segment);
    }
    return resolvedPath;
};