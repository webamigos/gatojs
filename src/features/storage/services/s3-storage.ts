import type { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type {
  ObjectStorage,
  S3StorageEnv,
  StreamWriteOptions,
} from "../contracts/storage.types";
import { writeExactLength } from "./exact-length-write";
import {
  dateOfUnixSecond,
  linkLifetime,
  type LinkLifetime,
  readLinkTo,
  writeLinkLifetime,
  writeLinkTo,
} from "./link-options";
import { StorageObjectExistsError } from "./storage-errors";
import { toNodeStream, toWebStream } from "./web-stream";

const LIST_PAGE_SIZE = 1000;
const STREAM_AGENT = { maxSockets: 500 };
const STREAM_HANDLER = { httpAgent: STREAM_AGENT, httpsAgent: STREAM_AGENT };

function isMissingObjectError(error: unknown): boolean {
  return (
    error instanceof NoSuchKey ||
    (error instanceof Error && error.name === "NoSuchKey")
  );
}

function isTakenKeyError(error: unknown): boolean {
  return (error as Error).name === "PreconditionFailed";
}

function createdOnce<T>(create: () => T): () => T {
  let created: T | undefined;
  return () => (created ??= create());
}

export function createS3Storage(config: S3StorageEnv): ObjectStorage {
  const client = createdOnce(() => createClient());
  // WHY: an open stream keeps its socket, so callers who read slowly would leave
  // none for the writes or the short calls of a shared client.
  const readClient = createdOnce(() => createClient(STREAM_HANDLER));
  const writeClient = createdOnce(() => createClient(STREAM_HANDLER));

  function createClient(
    requestHandler?: S3ClientConfig["requestHandler"],
  ): S3Client {
    return new S3Client({
      endpoint: config.S3_ENDPOINT,
      region: config.S3_REGION,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
        ...(config.S3_SESSION_TOKEN
          ? { sessionToken: config.S3_SESSION_TOKEN }
          : {}),
      },
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      requestHandler,
    });
  }

  async function sendStream(
    key: string,
    body: ReadableStream<Uint8Array>,
    { contentType, contentLength, ifAbsent }: StreamWriteOptions,
    upload: AbortController,
  ): Promise<void> {
    const payload = toNodeStream(body);
    // WHY: a failed body has already aborted the upload; without a listener its
    // error event would end the process.
    payload.on("error", () => undefined);
    try {
      await writeClient().send(
        new PutObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: key,
          Body: payload,
          ContentType: contentType,
          ContentLength: contentLength,
          IfNoneMatch: ifAbsent && "*",
        }),
        { abortSignal: upload.signal },
      );
    } catch (error) {
      throw isTakenKeyError(error) ? new StorageObjectExistsError() : error;
    }
  }

  function signedUrl(
    command: GetObjectCommand | PutObjectCommand,
    { issuedAt, expiresInSeconds }: LinkLifetime,
  ): Promise<string> {
    return getSignedUrl(client(), command, {
      expiresIn: expiresInSeconds,
      signingDate: dateOfUnixSecond(issuedAt),
      // WHY: the presigner signs every other header, but leaves this one out by
      // default, and then the bucket accepts any type.
      signableHeaders: new Set(["content-type"]),
    });
  }

  return {
    async put(key, body, contentType) {
      await client().send(
        new PutObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async get(key) {
      try {
        const result = await client().send(
          new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
        );
        const body = await result.Body?.transformToByteArray();
        return {
          body: body ?? new Uint8Array(),
          contentType: result.ContentType,
        };
      } catch (error) {
        if (isMissingObjectError(error)) {
          return null;
        }
        throw error;
      }
    },
    async putStream(key, body, options) {
      await writeExactLength(body, options, (exactBody, upload) =>
        sendStream(key, exactBody, options, upload),
      );
    },
    async getStream(key) {
      try {
        const result = await readClient().send(
          new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
        );
        return {
          body: toWebStream(result.Body as Readable),
          contentType: result.ContentType,
          contentLength: result.ContentLength,
        };
      } catch (error) {
        if (isMissingObjectError(error)) {
          return null;
        }
        throw error;
      }
    },
    async size(key) {
      try {
        const result = await client().send(
          new HeadObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
        );
        return result.ContentLength;
      } catch (error) {
        if (error instanceof Error && error.name === "NotFound") {
          return null;
        }
        throw error;
      }
    },
    async delete(key) {
      await client().send(
        new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
      );
    },
    async list(prefix, options) {
      const result = await client().send(
        new ListObjectsV2Command({
          Bucket: config.S3_BUCKET,
          Prefix: prefix,
          ContinuationToken: options?.cursor,
          MaxKeys: LIST_PAGE_SIZE,
        }),
      );
      const items =
        result.Contents?.flatMap((entry) =>
          entry.Key === undefined
            ? []
            : [
                {
                  key: entry.Key,
                  lastModified: entry.LastModified ?? new Date(0),
                  size: entry.Size ?? 0,
                },
              ],
        ) ?? [];
      return {
        items,
        ...(result.NextContinuationToken === undefined
          ? {}
          : { cursor: result.NextContinuationToken }),
      };
    },
    async listPrefixes(prefix, options) {
      const result = await client().send(
        new ListObjectsV2Command({
          Bucket: config.S3_BUCKET,
          Prefix: prefix,
          Delimiter: "/",
          ContinuationToken: options?.cursor,
          MaxKeys: LIST_PAGE_SIZE,
        }),
      );
      const prefixes =
        result.CommonPrefixes?.flatMap((entry) =>
          entry.Prefix === undefined ? [] : [entry.Prefix],
        ) ?? [];
      return {
        prefixes,
        ...(result.NextContinuationToken === undefined
          ? {}
          : { cursor: result.NextContinuationToken }),
      };
    },
    async readLink(key, options) {
      const lifetime = linkLifetime(options);
      const command = new GetObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: key,
      });
      return readLinkTo(await signedUrl(command, lifetime), lifetime);
    },
    async writeLink(key, options) {
      const lifetime = writeLinkLifetime(options);
      const { contentType } = options;
      const command = new PutObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: key,
        ContentType: contentType,
        IfNoneMatch: "*",
      });
      return writeLinkTo(
        await signedUrl(command, lifetime),
        lifetime,
        contentType,
      );
    },
    async deleteStaleWrites() {
      return 0;
    },
  };
}
