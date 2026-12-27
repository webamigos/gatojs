export interface StoredObject {
  body: Uint8Array;
  contentType: string | undefined;
}

export interface StoredObjectStream {
  body: ReadableStream<Uint8Array>;
  contentType: string | undefined;
  contentLength: number | undefined;
}

export interface StreamWriteOptions {
  contentType: string;
  contentLength: number;
  signal?: AbortSignal;
  ifAbsent?: true;
}

export interface ReadLinkOptions {
  expiresInSeconds?: number;
}

export interface WriteLinkOptions extends ReadLinkOptions {
  contentType: string;
  maxBytes: number;
}

export interface StorageLink {
  method: "GET" | "PUT";
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface StoredObjectInfo {
  key: string;
  lastModified: Date;
  size: number;
}

export interface ListOptions {
  cursor?: string;
}

export interface ListObjectsOptions extends ListOptions {
  under?: string;
}

export interface ObjectPage {
  items: StoredObjectInfo[];
  cursor?: string;
}

export interface PrefixPage {
  prefixes: string[];
  cursor?: string;
}

export interface ObjectStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  putStream(
    key: string,
    body: ReadableStream<Uint8Array>,
    options: StreamWriteOptions,
  ): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  getStream(key: string): Promise<StoredObjectStream | null>;
  size(key: string): Promise<number | null | undefined>;
  delete(key: string): Promise<void>;
  list(prefix: string, options?: ListOptions): Promise<ObjectPage>;
  listPrefixes(prefix: string, options?: ListOptions): Promise<PrefixPage>;
  readLink(key: string, options: ReadLinkOptions): Promise<StorageLink>;
  writeLink(key: string, options: WriteLinkOptions): Promise<StorageLink>;
  deleteStaleWrites(olderThan: Date): Promise<number>;
}

export type LocalStorageEnv = {
  STORAGE_PROVIDER: "local";
  STORAGE_LOCAL_PATH: string;
};

export type S3StorageEnv = {
  STORAGE_PROVIDER: "s3";
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
  S3_SESSION_TOKEN?: string;
  S3_BUCKET: string;
  S3_FORCE_PATH_STYLE: boolean;
};

export type StorageEnv = LocalStorageEnv | S3StorageEnv;
