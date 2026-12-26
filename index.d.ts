/// <reference lib="dom" />

/** JSON-compatible value in a CryptPad drive snapshot. */
export type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | {[key: string]: JsonValue};

/**
 * A detached snapshot of the CryptPad personal-drive data.
 * Its internal shape follows CryptPad's storage format and may evolve.
 */
export type CryptPadDriveTree = Record<string, JsonValue>;

/** SDK-wide settings for a CryptPad instance. */
export interface CryptPadSDKConfiguration {
    /** Instance base URL. Only its origin is used; must use HTTP or HTTPS. */
    serverUrl: string;
    /** Custom CryptPad login salt, if configured by the instance administrator. */
    loginSalt?: string;
    /** Optional host for account blocks and uploaded blobs; only its origin is used. */
    fileHost?: string;
    /** WebSocket path override, e.g. `/cryptpad_websocket`. */
    websocketPath?: string;
    /** Complete WebSocket URL override; takes precedence over `websocketPath`. */
    websocketUrl?: string;
}

/** Credentials for a normal CryptPad username/password login. */
export interface ConnectionOptions {
    username: string;
    password: string;
    /** Optional CryptPad session bearer token for protected account blocks. */
    sessionToken?: string;
    /** Per-connection override for the instance's custom login salt. */
    loginSalt?: string;
}

/** Credentials already established by CryptPad's SSO login flow. */
export interface SSOConnectionOptions {
    /** CryptPad account seed, such as the `SSO_seed` value. */
    seed: string;
    /** CryptPad password; may be empty for passwordless SSO accounts. */
    password?: string;
    /** Optional CryptPad session bearer token, such as `Session_JWT`. */
    sessionToken?: string;
    /** Per-connection override for the instance's custom login salt. */
    loginSalt?: string;
}

/** Progress in the encrypted blob upload, in the range 0-100. */
export type UploadProgressCallback = (percent: number) => void;

/** Details about a previous incomplete upload for this file. */
export interface PendingUploadInfo {
    id: string;
    size: number;
}

/**
 * Return true (or a promise resolving to true) to cancel a previous pending
 * upload and continue; return false to reject the new upload.
 */
export type PendingUploadCallback =
    (pending: PendingUploadInfo) => boolean | Promise<boolean>;

/** Optional upload name and lifecycle callbacks. */
export interface UploadOptions {
    /** Name stored in the drive; defaults to `file.name`, then `"file"`. */
    name?: string;
    /** Called after each encrypted chunk is accepted by the file host. */
    onProgress?: UploadProgressCallback;
    /** Called only if the server reports an upload for this file is pending. */
    onPending?: PendingUploadCallback;
    /** Optional path in the personal drive to store the file; defaults to root. */
    path?: string[];
}

/** Metadata written for the uploaded file. */
export interface UploadedFileMetadata {
    name: string;
    type: string;
    size: number;
    owners: string[];
}

/** Result of uploading and adding a file to the personal drive. */
export interface UploadResult {
    /** Identifier of the new drive entry. */
    id: string;
    /** CryptPad channel identifier storing the encrypted file. */
    channel: string;
    /** CryptPad file URL fragment, e.g. `/file/#...`. */
    href: string;
    metadata: UploadedFileMetadata;
}

/** An active connection to a CryptPad personal drive. */
export interface CryptPadSession {
    /**
     * Return a detached snapshot of the personal drive's raw CryptPad data.
     * Changes to the returned object do not update the server.
     * @throws {Error} If the session has already been closed.
     */
    getDriveTree(): CryptPadDriveTree;

    /**
     * Encrypt and upload a browser `File` or `Blob`, then add its entry to the
     * personal drive and wait for the drive channel to synchronize.
     * @throws {Error} For invalid input, pending-upload rejection, network,
     * server, or closed-session errors.
     */
    uploadFile(file: File | Blob, options?: UploadOptions): Promise<UploadResult>;

    /** Close the realtime connection. Repeated calls have no effect. */
    close(): void;
}

/** SDK instance configured for a CryptPad deployment. */
export interface CryptPadSDK {
    /** Connect with a CryptPad username and password. */
    connect(credentials: ConnectionOptions): Promise<CryptPadSession>;

    /**
     * Connect with an SSO seed and the CryptPad token already obtained by
     * signing in to the instance. This method does not perform OIDC/SAML.
     */
    connectWithSSO(credentials: SSOConnectionOptions): Promise<CryptPadSession>;
}

/**
 * Create a browser SDK client. The CryptPad deployment must allow the
 * application's origin for account-block requests, uploads, and WebSockets.
 */
export declare function createCryptPadSDK(
    configuration: CryptPadSDKConfiguration
): CryptPadSDK;
