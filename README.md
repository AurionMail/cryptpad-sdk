# CryptPad Browser SDK

Independent browser SDK for connecting to a CryptPad instance, reading a
personal drive tree, and uploading an encrypted file.

The SDK is a browser-side client, not a server-side proxy. The CryptPad instance
must permit the calling application's exact origin for HTTP requests and
WebSocket connections. Keep credentials in trusted client-side code and do not
send them to application servers or log them.

## TypeScript

The npm package includes `index.d.ts` declarations for all public methods,
configuration options, callbacks, and return values. No separate `@types`
package is required.

```ts
import {createCryptPadSDK} from 'cryptpad-browser-sdk';

const sdk = createCryptPadSDK({serverUrl: 'https://cryptpad.example'});
const session = await sdk.connect({username: 'alice', password: passwordFromUser});
const drive = session.getDriveTree();
const uploaded = await session.uploadFile(file, {onProgress: percent => {
    console.log(`${percent}%`);
}});
session.close();
```

The package expects TypeScript's browser/DOM library because upload accepts a
browser `File` or `Blob`.

## Install and use

Build the ESM and browser bundles with `npm run build`, then use the ESM bundle:

```js
import {createCryptPadSDK} from './dist/cryptpad-browser-sdk.js';

const sdk = createCryptPadSDK({
    serverUrl: 'https://cryptpad.example',
    // Set only when the instance has a custom loginSalt.
    loginSalt: '',
    // Optional overrides for non-default CryptPad deployments.
    fileHost: 'https://files.cryptpad.example',
    websocketPath: '/cryptpad_websocket',
});

const session = await sdk.connect({
    username: 'alice',
    password: 'CryptPad password',
    sessionToken: '', // optional bearer token for a protected account block
});

const tree = session.getDriveTree();
const newFolderPath = await session.createFolder(['root', 'Documents'], 'Reports');
await session.moveItem(
    ['root', 'Documents', 'report.pdf'],
    ['root', 'Archive']
);
await session.deleteFile(['root', 'Archive', 'old-report.pdf']);
const uploaded = await session.uploadFile(file, {
    path: ['Documents', 'Reports'], // omit to add the file at the drive root
    onProgress: percent => console.log(percent),
});
console.log(tree, uploaded.href);
session.close();
```

The `iife` bundle exposes the same API as `window.CryptPadBrowserSDK`.

See the [API reference](docs/API.md) for complete option, callback, return
value, error, and lifecycle details.

`createFolder`, `moveItem`, and `deleteFile` use drive paths as arrays of names
including the `root` segment. `createFolder` resolves to the newly created
folder's full path. File replacement with the same CryptPad file link is not
supported by CryptPad's native file-upload protocol; uploading a replacement
creates a new link.

## Admin API

An authenticated session exposes `session.admin` methods backed by CryptPad's
admin RPC. The server only accepts them when the connected account's signing
key is authorized as an instance admin. The API lists and changes custom
storage quota overrides and adds/removes admin keys; it does not enumerate all
accounts or expose the full account diagnostics shown by the CryptPad admin
panel.

## Try the browser demo

Clone the repository and open `example/index.html` in a browser. The example
loads the checked-in UMD bundle directly; it does not require installing
dependencies or running a build. Enter a CryptPad server and either a password
or SSO credentials to connect, inspect the drive tree, and upload a file.

The page never stores or logs credentials. A page opened as `file://` has the
opaque `null` origin, which most CryptPad deployments will not allow for
cross-origin requests. If the connection is rejected by CORS or WebSocket
origin checks, serve the example from an origin explicitly allowed by the
CryptPad administrator instead. Do not enable permissive `null`-origin CORS
on a production CryptPad instance.

## SSO

The official CryptPad SSO plugin performs the OIDC/SAML exchange on the
CryptPad instance and provides an internal CryptPad seed and, when required,
a session bearer token to CryptPad's own login page. This SDK does not run the
IdP exchange. Instead, pass the already-established SSO credentials:

```js
const session = await sdk.connectWithSSO({
    seed: ssoSeed,
    password: '', // empty when the SSO account has no CryptPad password
    sessionToken,
});
```

To retrieve those values after signing in through SSO, open the CryptPad
instance in the authenticated browser profile and inspect its own origin's
local storage:

```js
localStorage.getItem('SSO_seed');
localStorage.getItem('Session_JWT');
```

`SSO_seed` is the account key-derivation identifier (not necessarily the
displayed username). `Session_JWT` is the optional CryptPad session bearer
token; it is separate from the IdP's OIDC/SAML token. Both values are
credentials. An application hosted on a different origin cannot read CryptPad's
local storage; the user must transfer them through a trusted mechanism. Never
embed either value in source code, URLs, telemetry, or logs.

If the instance has a custom `loginSalt`, configure the same value when creating
the SDK. Ask the CryptPad instance administrator for it; without the matching
salt, password-derived keys will not locate the account.

`websocketUrl` can be used instead of `websocketPath` when the deployment gives
you a complete `ws://` or `wss://` URL.

## Cross-origin setup and scope

For a browser application on another origin, the instance/reverse proxy must
allow that exact origin for account-block reads (including credentials), upload
requests, and WebSocket connections. Use explicit origins rather than `*`;
credentialed CORS responses cannot use a wildcard. Follow the CORS and
WebSocket guidance for the CryptPad deployment and its reverse proxy.

This first release supports personal drives stored with the account channel.
Team drives and separate drive channels are not supported.

## CryptPad source

The interoperability modules under `src/vendor/cryptpad` are adapted from
[CryptPad](https://github.com/cryptpad/cryptpad) and retain their source
copyright and SPDX notices. They are distributed under AGPL-3.0-or-later.