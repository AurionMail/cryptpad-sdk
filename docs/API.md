# API Reference

This reference describes the public TypeScript API exported by
`cryptpad-browser-sdk`. The package is browser-only and expects the browser
`File`, `Blob`, `fetch`, WebSocket, and DOM APIs.

## Create a client

```ts
import {createCryptPadSDK} from 'cryptpad-browser-sdk';

const sdk = createCryptPadSDK({
    serverUrl: 'https://cryptpad.example',
    loginSalt: 'instance-specific-salt',
    fileHost: 'https://files.cryptpad.example',
    websocketPath: '/cryptpad_websocket',
});
```

`serverUrl` is required and must be an HTTP(S) URL. Its origin is used for
CryptPad API and account-block requests. `fileHost`, when supplied, is also
reduced to its origin and used for account blocks and encrypted blob uploads.
`websocketUrl` may instead specify the complete `ws://` or `wss://` URL; when
set, it takes precedence over `websocketPath`. `websocketPath` is useful when
an instance uses a non-default WebSocket endpoint. Leave both WebSocket
overrides unset to use CryptPad's default URL.

`loginSalt` is normally omitted. Supply it only if the instance administrator
has configured a custom CryptPad login salt. A wrong or missing custom salt
prevents the SDK from deriving the correct account's keys.

## Connect with a password

```ts
const session = await sdk.connect({
    username: 'alice',
    password: userSuppliedPassword,
    sessionToken, // optional
});
```

`username` and `password` are required strings. The username is trimmed and
lowercased before key derivation. `sessionToken` is an optional CryptPad
session bearer token sent when retrieving a protected account block; it is
not an OIDC/SAML identity-provider token. A per-connection `loginSalt` can
override the client setting.

## Connect after SSO

The SSO plugin completes the OIDC/SAML exchange in CryptPad. The SDK accepts
the CryptPad credentials already established by that flow; it does not
redirect to or communicate with the identity provider.

```ts
const session = await sdk.connectWithSSO({
    seed: ssoSeed,
    password: '', // optional; empty for passwordless SSO accounts
    sessionToken,
});
```

`seed` is required and is the CryptPad account key-derivation identifier. `sessionToken`
can be the optional `Session_JWT` value. Both are sensitive, but are known by admins.

## Read the personal drive

```ts
const tree = session.getDriveTree();
```

The method synchronously returns a detached JSON-compatible snapshot of the
raw CryptPad personal-drive structure. It is not a normalized list of files:
it retains CryptPad's storage keys and shape, which may change between
CryptPad versions. Mutating this snapshot does not modify the account or the
live drive. Team drives and separate drive channels are not supported.

Calling this method after `session.close()` throws an `Error`.

Example of tree :
```json
{
  "filesData": {
    "193463080362047": {
      "channel": "b152b5624fb44c895bd57fb20c03f1dc18b9fa861976d42f",
      "fileType": "image/png",
      "href": "/file/#/2/file/vrqaArEjo8F0XpA9HoH-4SC-/",
      "owners": [
        "lgTw9nJCaoXm+xZdVcH/HzSW+rdfRByzCcCO/Whqlwo="
      ],
      "title": "Capture d'écran_20261204_211700.png"
    },
    "829521599034823": {
      "channel": "f8eafc17f84cd8a72735402f34e591a30f84af19481fc6f5",
      "fileType": "image/png",
      "href": "/file/#/2/file/mxwgge10M+FDg3LAZahSaCVS/",
      "owners": [
        "lgTw9nJCaoXm+xZdVcH/HzSW+rdfRByzCcCO/Whqlwo="
      ],
      "title": "Capture d'écran_20261223_103818.png"
    },
    "1303403027587976": {
      "channel": "9cd28fb0acbc042d85f0c47028974229020ccac787fe9d62",
      "fileType": "text/plain",
      "href": "/file/#/2/file/lZZ+HsRdDMQJuQgGtQmMD9dd/",
      "owners": [
        "lgTw9nJCaoXm+xZdVcH/HzSW+rdfRByzCcCO/Whqlwo="
      ],
      "title": "verrous.txt"
    },
    "1461668934343984": {
      "atime": 1797952964629,
      "channel": "e98a9bbed1fd79746daea06eba093acfe428b725c5dd1243",
      "ctime": 1797952964629,
      "fileType": "application/x-javascript",
      "href": "/file/#/2/file/ZXWCQ+Qb3qtWABiKyuUbxIT5/",
      "owners": [
        "lgTw9nJCaoXm+xZdVcH/HzSW+rdfRByzCcCO/Whqlwo="
      ],
      "title": "build.js"
    }
  },
  "root": {
    "16231da5f242fdededc2146d36df400b": 1461668934343984,
    "2dfd3e677dd42ad7052fee7dbc091c0b": 829521599034823,
    "30626334861fb3eabc2e947c83282a55": 1303403027587976,
    "cooldirectory": {
      "cd0f84f171d48089a62bdc5f43d9402d": 193463080362047
    }
  },
  "sharedFolders": {},
  "sharedFoldersTemp": {},
  "static": {},
  "template": [],
  "trash": {}
}
```

## Create a folder

```ts
const folderPath = await session.createFolder(['root', 'Documents'], 'Reports');
// return ['root', 'Documents', 'Reports']
```

`createFolder(path, name)` creates a folder with the given name inside the
existing personal folder at `path`. Paths are arrays of names beginning with
`'root'`; use `['root']` to create a folder at the drive root. The promise
resolves to the created folder's full path after the drive realtime channel
synchronizes. Missing paths, shared folders, empty names, and duplicate folder
names reject with an `Error`.

## Drive paths

A drive path is an array of **drive tree keys**, starting with `'root'` (or
`'trash'`, see [Work with the trash](#work-with-the-trash)).

- A folder's key is its name.
- A file's key is the opaque identifier under which it appears in the tree. It
  is **not** its file name, nor its `filesData` id (the number).

With the example tree above, the image inside `cooldirectory` is:

```ts
['root', 'cooldirectory', 'cd0f84f171d48089a62bdc5f43d9402d']
```

To find a file by its displayed name, or from the `id` returned by
`uploadFile`, search the tree:

```ts
function findFiles(tree, matches, folder = tree.root, path = ['root']) {
    return Object.entries(folder).flatMap(([key, value]) => {
        if (typeof value === 'number') {
            const data = tree.filesData[value];
            return data && matches(data, value) ? [[...path, key]] : [];
        }
        return value && typeof value === 'object' ?
            findFiles(tree, matches, value, [...path, key]) : [];
    });
}

const tree = session.getDriveTree();
const byName = findFiles(tree, data => (data.filename || data.title) === 'report.pdf');
const byId = findFiles(tree, (data, id) => id === Number(uploaded.id));
```

`moveItem`, `trashItem` and `deleteFile` accept one path (`string[]`) or several
(`string[][]`), mixing files and folders freely. For a batch:

- every path is validated before anything changes; one invalid path rejects the
  whole call and nothing is modified;
- duplicate paths are ignored, as are items inside a folder that is also listed
  (they follow that folder);
- an empty array is rejected.

## Move items

```ts
// One item (unchanged signature)
await session.moveItem(
    ['root', 'cooldirectory', 'cd0f84f171d48089a62bdc5f43d9402d'],
    ['root'],
);

// Several files and folders at once
await session.moveItem(
    [
        ['root', '16231da5f242fdededc2146d36df400b'],
        ['root', 'cooldirectory'],
    ],
    ['root', 'Archive'],
);
```

The destination is an existing personal folder, not a new name.

> **A moved file receives a new key.** CryptPad generates it, so call
> `getDriveTree()` again before acting on that file. Folders keep their name.

Moving an item into its current folder is a no-op. Shared folders, missing
paths, moving a folder into itself or a descendant, and a folder name already
used in the destination (or twice in the same batch) are rejected.

## Move items to the trash

```ts
await session.trashItem(['root', '16231da5f242fdededc2146d36df400b']);
await session.trashItem([
    ['root', '2dfd3e677dd42ad7052fee7dbc091c0b'],
    ['root', 'cooldirectory'],
]);

// Equivalent, using moveItem with the special destination ['trash']
await session.moveItem([['root', 'cooldirectory']], ['trash']);
```

## Work with the trash

`tree.trash` lists entries by name (the folder name, or the former key of a
file). Each name holds an array, since several items can share it:

```json
"trash": {
    "cooldirectory": [{"element": {"cd0f84f171d48089a62bdc5f43d9402d": 193463080362047}, "path": ["root"]}]
}
```

A trash path is `['trash', name, index, 'element']`, optionally followed by keys
inside a trashed folder. `index` is a string or an integer.

```ts
const entry = ['trash', 'cooldirectory', '0', 'element'];

// Restore: entry.path holds the original parent folder
const {path} = session.getDriveTree().trash.cooldirectory[0];
await session.moveItem(entry, path); // or any other existing folder

// Delete one file inside a trashed folder, permanently
await session.deleteFile([...entry, 'cd0f84f171d48089a62bdc5f43d9402d']);

// Empty the trash
const all = Object.entries(session.getDriveTree().trash).flatMap(
    ([name, list]) => list.map((_, index) => ['trash', name, index, 'element']));
if (all.length) { await session.deleteFile(all); }
```

`moveItem` and `deleteFile` accept trash paths, including batches.
`renameFile`, `downloadFile` and `trashItem` do not.

- **Indexes shift** when an entry of the same name is restored or deleted. Call
  `getDriveTree()` again before building another trash path, and pass related
  paths in one batch.
- Restoring a file gives it a new key. A trashed folder gets its name back.
- If the original folder no longer exists, or the folder name is already taken,
  the restore is rejected and nothing changes.

## Rename a file or folder

```ts
await session.renameFile(
    ['root', 'cooldirectory', 'cd0f84f171d48089a62bdc5f43d9402d'],
    'holiday.png',
);
await session.renameFile(['root', 'cooldirectory'], 'Pictures');
```

For a file, this sets `filesData[id].filename`, the name CryptPad displays. The
key and `title` are unchanged, and `downloadFile` returns the new name. For a
folder, the name is also its key, so its path changes. One item per call. Empty
names, shared folders and a folder name already used by a sibling are rejected.
Renaming to the same name is a no-op.

## Delete items permanently

```ts
await session.deleteFile(['root', '30626334861fb3eabc2e947c83282a55']);
await session.deleteFile([
    ['root', '2dfd3e677dd42ad7052fee7dbc091c0b'],
    ['root', 'cooldirectory'], // the folder and all its content
]);
```

`deleteFile` removes the entries from the personal drive **without using the
trash**. It accepts folders too, despite its name. Folders that are, or contain,
shared folders are rejected. It only removes drive references: the SDK does not
send a request to destroy the encrypted blob on the server.

All these operations resolve after the drive realtime channel synchronizes, and
reject with an `Error` for invalid paths, mutation errors or a closed session.

## Replace a file

The SDK does not expose a `replaceFile` method, because CryptPad's native file upload
creates an encrypted blob channel and file secret for each upload. Its public
file link contains the information needed to open that specific blob; there is
no generic file-version upload operation that replaces the blob while
preserving the existing link. Uploading a new file creates a new link and a
new drive entry. CryptPad's `lastVersion` metadata is used by specific
integrations such as OnlyOffice and is not a general file replacement API.

## Upload a file

```ts
const result = await session.uploadFile(file, {
    name: 'report.pdf',
    path: ['Documents', 'Reports'],
    onProgress(percent) {
        console.log(`${percent}%`);
    },
    onPending(pending) {
        // Return true to cancel this pending upload and continue.
        return confirm(`Cancel pending upload ${pending.id}?`);
    },
});
```

The first argument must be a browser `File` or `Blob`. The data is encrypted
in the browser before chunks are sent. The upload is finalized through
CryptPad's upload protocol and a file entry is inserted into the personal
drive; the promise resolves after the drive channel synchronizes.

`name` overrides the drive title. Without it, the SDK uses `file.name`, or
`"file"` for a Blob without a name. File type comes from `file.type`, falling
back to `application/octet-stream`. `onProgress` receives a number from 0
through 100 after each server-accepted encrypted chunk; for an empty file no
chunk callback is guaranteed. If CryptPad reports a previous pending upload
for the same file, `onPending` receives its `{id, size}`. Return `true` (or
resolve to `true`) to cancel that previous upload and proceed. If the callback
is omitted or resolves to false, `uploadFile` rejects instead of overwriting
the pending upload.

`path` is an optional array of existing folder names relative to the personal
drive root. For example, `['Documents', 'Reports']` places the file inside
`root/Documents/Reports`. Omit it or pass `[]` to place the file at the root.
All path segments must refer to existing personal-drive folders; the SDK does
not create folders automatically. Missing folders, files used as folders, and
shared folders are rejected before the file upload begins.

The result contains:

| Property | Meaning |
| --- | --- |
| `id` | Identifier for the new personal-drive entry |
| `channel` | CryptPad channel identifier for the encrypted file |
| `href` | CryptPad file link fragment, such as `/file/#...` |
| `metadata` | Stored name, MIME type, plaintext size in bytes, and owner keys |

Upload errors reject the promise with an `Error`, including invalid input,
invalid paths, server or network failures, a rejected pending-upload
condition, and use of a closed session. An upload error may leave an
incomplete server-side upload; reconnecting and retrying can invoke
`onPending`.

## Download a file
```ts
const file = await session.downloadFile(['root', 'Documents', '16231da5f242fdededc2146d36df400b']);
const blob: Blob = file;
```
`downloadFile(path)` fetches and decrypts a file from the personal drive and resolves to a browser `File` with its MIME type and its drive name (the renamed one if any, otherwise the original). 
It does not create an anchor or otherwise trigger a browser download; the returned
`File` can be passed to application code or used as a `Blob`. The request uses the configured `fileHost` when present, otherwise `serverUrl`. The complete encrypted file is loaded into memory before decryption.

The path must identify a file with a valid CryptPad file link. Missing paths, folders, failed HTTP requests, invalid links, decryption errors, and a closed session reject with an `Error`.

## Close the session

```ts
session.close();
```

This closes the Pinpad and ws realtime connection. It is safe to call repeatedly.
After closing, drive reads and new uploads throw an `Error`.

## Admin API

The connected session exposes `session.admin`. These methods use CryptPad's
admin RPC/decree interface. CryptPad authorizes requests using the connected
account's signing key (the key must be configured as an instance admin);
having an SSO seed, password, or session token alone does not confer admin
rights. Unauthorized calls reject with an `Error` from the server. Calls after
closing the session also reject.

### List and read custom storage plans

```ts
const plans = await session.admin.listCustomStoragePlans();
const plan = await session.admin.getCustomStoragePlan(accountKey);
```

`listCustomStoragePlans()` returns a map keyed by the account key understood by
CryptPad's quota decrees. Each value contains `limit` in bytes, `plan`, and an
optional `note`. `getCustomStoragePlan(accountKey)` returns that override or
`undefined` if the key has none. This lists only custom quota overrides; it is
not an enumeration of all registered users and does not report their used
storage, online status, pinned files, or other account diagnostics. CryptPad's
admin page obtains those details using worker commands that are not exposed by
this standalone browser SDK's admin RPC.

### Set or remove a custom storage plan

```ts
await session.admin.setCustomStoragePlan(accountKey, {
    limitBytes: 5 * 1024 * 1024 * 1024,
    note: 'Support plan',
});

await session.admin.removeCustomStoragePlan(accountKey);
```

The limit must be a non-negative safe integer in bytes. The SDK sends
CryptPad's `SET_QUOTA` decree with plan name `custom`, or `RM_QUOTA` to remove
the override. These operations require admin permission and mutate server
state.

### Promote or remove an admin

```ts
await session.admin.promoteToAdmin({
    username: 'alice',
    publicKey: aliceEd25519PublicKey,
});

await session.admin.removeAdmin(aliceEd25519PublicKey);
```

`publicKey` is the account's base64 Ed25519 public signing key. Promotion
creates CryptPad's canonical user signing-key string using the instance
origin, then sends `ADD_ADMIN_KEY`; removal sends `RM_ADMIN_KEY`. The server
may reject hard-coded admin keys or keys the caller is not allowed to change.
Admin key changes are instance-wide and should only be made by an authorized
administrator.

## Deployment requirements and security

For cross-origin use, configure the CryptPad instance and reverse proxy to
allow the application's exact origin for credentialed account-block reads,
upload requests, and WebSocket connections. Credentialed CORS must not use
`Access-Control-Allow-Origin: *`.

This SDK includes CryptPad-derived modules distributed under
AGPL-3.0-or-later; see [Third-party notices](../THIRD_PARTY_NOTICES.md).