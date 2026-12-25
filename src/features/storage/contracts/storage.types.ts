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
}

export interface StoredObjectInfo {
  key: string;
  lastModified: Date;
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
  list(prefix: string, cursor?: string): Promise<ObjectPage>;
  listPrefixes(prefix: string, cursor?: string): Promise<PrefixPage>;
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
