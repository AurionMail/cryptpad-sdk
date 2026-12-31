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
    /**
     * Existing destination folder, as folder names relative to the drive root.
     * Omit or pass an empty array to add the file at the root.
     */
    path?: string[];
    /** Called after each encrypted chunk is accepted by the file host. */
    onProgress?: UploadProgressCallback;
    /** Called only if the server reports an upload for this file is pending. */
    onPending?: PendingUploadCallback;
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

/** Per-account custom storage quota returned by CryptPad's admin RPC. */
export interface CustomStoragePlan {
    limit: number;
    plan: string;
    note?: string;
}

/** Input for setting a custom storage quota. Limits are specified in bytes. */
export interface SetCustomStoragePlanOptions {
    limitBytes: number;
    note?: string;
}

/** CryptPad account identity used to grant the admin-key decree. */
export interface AdminAccount {
    username: string;
    /** CryptPad Ed25519 public signing key, base64-encoded. */
    publicKey: string;
}

/**
 * Administrative operations supported by CryptPad's admin RPC/decrees.
 * The server verifies that the connected signing key has admin privileges.
 */
export interface CryptPadAdminAPI {
    /**
     * Return the accounts with custom storage overrides, keyed by the
     * CryptPad account key accepted by SET_QUOTA/RM_QUOTA.
     * This is not a list of all registered CryptPad accounts.
     */
    listCustomStoragePlans(): Promise<Record<string, CustomStoragePlan>>;
    /** Read the custom storage override for one account key, if it exists. */
    getCustomStoragePlan(accountKey: string): Promise<CustomStoragePlan | undefined>;
    /** Set a custom quota in bytes and an optional admin note. */
    setCustomStoragePlan(
        accountKey: string,
        options: SetCustomStoragePlanOptions
    ): Promise<void>;
    /** Remove the custom quota override for one account key. */
    removeCustomStoragePlan(accountKey: string): Promise<void>;
    /** Add this account's signing key to the instance admin keys. */
    promoteToAdmin(account: AdminAccount): Promise<void>;
    /** Remove an account's Ed25519 public signing key from admin keys. */
    removeAdmin(publicKey: string): Promise<void>;
}

/**
 * Drive tree path, starting with `'root'`: folder names, then for a file its
 * key in the tree (not its displayed name). `moveItem` and `deleteFile` also
 * accept `['trash', name, index, 'element', ...]` sources, to restore or delete.
 */
export type DrivePath = string[];

/** An active connection to a CryptPad personal drive. */
export interface CryptPadSession {
    /** Admin-only methods; unauthorized calls are rejected by CryptPad. */
    admin: CryptPadAdminAPI;

    /**
     * Return a detached snapshot of the personal drive's raw CryptPad data.
     * Changes to the returned object do not update the server.
     * @throws {Error} If the session has already been closed.
     */
    getDriveTree(): CryptPadDriveTree;

    /**
     * Create a folder inside an existing personal drive folder.
     * `path` includes the root segment, e.g. `['root', 'Documents']`.
     * Resolves to the full path of the created folder.
     */
    createFolder(path: string[], name: string): Promise<string[]>;

    /**
     * Move one or several files/folders into an existing personal drive folder.
     * A path starts with `'root'`. Folders are identified by name, files by
     * their key in the drive tree (not their displayed name), e.g.
     * `['root', 'cooldirectory', 'cd0f84f171d48089a62bdc5f43d9402d']`.
     * A moved file receives a new key: read the tree again before reusing it.
     * A destination of `['trash']` is equivalent to `trashItem`.
     */
    moveItem(fromPaths: DrivePath | DrivePath[], destinationPath: DrivePath): Promise<void>;

    /** Move one or several files/folders to the CryptPad trash. */
    trashItem(paths: DrivePath | DrivePath[]): Promise<void>;

    /**
     * Change the displayed name of a file, or the name of a folder.
     * A file keeps its key; a folder's path changes with its name.
     */
    renameFile(path: DrivePath, newName: string): Promise<void>;

    /**
     * Permanently remove one or several files/folders (with their content)
     * from the personal drive. This does not use the trash.
     */
    deleteFile(paths: DrivePath | DrivePath[]): Promise<void>;

    /**
     * Encrypt and upload a browser `File` or `Blob`, then add its entry to the
     * personal drive and wait for the drive channel to synchronize.
     * @throws {Error} For invalid input, pending-upload rejection, network,
     * server, or closed-session errors.
     */
    uploadFile(file: File | Blob, options?: UploadOptions): Promise<UploadResult>;

    /**
     * Fetch and decrypt a file from the personal drive.
     * Resolves to a browser `File`; it does not trigger a browser download.
     * `path` includes the root segment, e.g. `['root', 'Documents', '<file key>']`.
     */
    downloadFile(path: string[]): Promise<File>;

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