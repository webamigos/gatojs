import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type {
  ObjectStorage,
  S3StorageEnv,
  StreamWriteOptions,
} from "../contracts/storage.types";
import { writeExactLength } from "./exact-length-write";
import { toNodeStream, toWebStream } from "./web-stream";

const LIST_PAGE_SIZE = 1000;

function isMissingObjectError(error: unknown): boolean {
  return (
    error instanceof NoSuchKey ||
    (error instanceof Error && error.name === "NoSuchKey")
  );
}

function webStreamOf(body: unknown): ReadableStream<Uint8Array> {
  if (!(body instanceof Readable)) {
    throw new TypeError("S3 answered without a readable object body");
  }
  return toWebStream(body);
}

export function createS3Storage(config: S3StorageEnv): ObjectStorage {
  let cachedClient: S3Client | undefined;

  function client(): S3Client {
    cachedClient ??= new S3Client({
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
    });
    return cachedClient;
  }

  async function sendStream(
    key: string,
    body: ReadableStream<Uint8Array>,
    { contentType, contentLength }: StreamWriteOptions,
  ): Promise<void> {
    const upload = new AbortController();
    const payload = toNodeStream(body);
    payload.on("error", () => upload.abort());
    try {
      await client().send(
        new PutObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: key,
          Body: payload,
          ContentType: contentType,
          ContentLength: contentLength,
        }),
        { abortSignal: upload.signal },
      );
    } catch (error) {
      payload.destroy();
      upload.abort();
      throw error;
    }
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
      await writeExactLength(body, options.contentLength, (exactBody) =>
        sendStream(key, exactBody, options),
      );
    },
    async getStream(key) {
      try {
        const result = await client().send(
          new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
        );
        return {
          body: webStreamOf(result.Body),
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
    async list(prefix, cursor) {
      const result = await client().send(
        new ListObjectsV2Command({
          Bucket: config.S3_BUCKET,
          Prefix: prefix,
          ContinuationToken: cursor,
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
    async listPrefixes(prefix, cursor) {
      const result = await client().send(
        new ListObjectsV2Command({
          Bucket: config.S3_BUCKET,
          Prefix: prefix,
          Delimiter: "/",
          ContinuationToken: cursor,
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
  };
}
