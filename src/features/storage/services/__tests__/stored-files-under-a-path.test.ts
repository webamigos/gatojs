// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { bucket } = vi.hoisted(() => ({
  bucket: new Map<string, { size: number; lastModified: Date }>(),
}));

vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  const SERVER_PAGE_SIZE = 2;

  function answerList(input: {
    Prefix?: string;
    ContinuationToken?: string;
    MaxKeys?: number;
  }) {
    const after = String(input.ContinuationToken ?? "").replace(/^after:/, "");
    const found = [...bucket.keys()]
      .filter((key) => key.startsWith(input.Prefix ?? "") && key > after)
      .sort();
    const page = found.slice(
      0,
      Math.min(input.MaxKeys ?? 1000, SERVER_PAGE_SIZE),
    );
    return {
      Contents: page.map((key) => ({
        Key: key,
        Size: bucket.get(key)!.size,
        LastModified: bucket.get(key)!.lastModified,
      })),
      ...(found.length > page.length
        ? { NextContinuationToken: `after:${page.at(-1)}` }
        : {}),
    };
  }

  return {
    ...actual,
    S3Client: class {
      async send(command: unknown) {
        if (command instanceof actual.ListObjectsV2Command) {
          return answerList(command.input);
        }
        if (command instanceof actual.PutObjectCommand) {
          bucket.set(command.input.Key!, {
            size: (command.input.Body as Uint8Array).byteLength,
            lastModified: new Date(),
          });
          return {};
        }
        if (command instanceof actual.DeleteObjectCommand) {
          bucket.delete(command.input.Key!);
          return {};
        }
        throw new Error("the fake bucket does not know this command");
      }
    },
  };
});

import { createInMemoryStorage } from "../../testing/in-memory-storage";
import { createLocalStorage } from "../local-storage";
import { createS3Storage } from "../s3-storage";
import { createScopedStorage } from "../scoped-storage";
import {
  A,
  describeStoredFilesUnderAPath,
  keysOf,
} from "./stored-files-under-a-path-contract";

let root: string;

beforeEach(async () => {
  bucket.clear();
  root = await mkdtemp(path.join(tmpdir(), "gato-under-a-path-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describeStoredFilesUnderAPath({
  label: "memory with pages of 2",
  open: () => createInMemoryStorage({ pageSize: 2 }),
  pagesOfFiveFiles: [2, 2, 1],
  keepsFolderMarkers: true,
});

describeStoredFilesUnderAPath({
  label: "S3 with a server that answers pages of 2",
  open: () =>
    createS3Storage({
      STORAGE_PROVIDER: "s3",
      S3_ENDPOINT: "http://localhost:9100",
      S3_REGION: "auto",
      S3_ACCESS_KEY_ID: "key",
      S3_SECRET_ACCESS_KEY: "secret",
      S3_BUCKET: "bucket",
      S3_FORCE_PATH_STYLE: true,
    }),
  pagesOfFiveFiles: [2, 2, 1],
  keepsFolderMarkers: true,
});

describeStoredFilesUnderAPath({
  label: "local disk",
  open: () => createLocalStorage(root),
  pagesOfFiveFiles: [5],
  keepsFolderMarkers: false,
});

describe("more files under a path than one page of the local disk", () => {
  beforeEach(async () => {
    const record = path.join(root, "orgs/org1/reports/rec1");
    await mkdir(record, { recursive: true });
    await mkdir(path.join(root, "orgs/org1/reports/rec10"));
    await writeFile(path.join(root, "orgs/org1/reports/rec10/d.pdf"), "d");
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        writeFile(
          path.join(record, `${String(index).padStart(4, "0")}.pdf`),
          "x",
        ),
      ),
    );
  });

  it("lists the last file on the second page", async () => {
    const storage = createScopedStorage(createLocalStorage(root));

    const first = await storage.listObjects(A, "reports", { under: "rec1" });
    const second = await storage.listObjects(A, "reports", {
      under: "rec1",
      cursor: first.cursor,
    });

    expect(first.items).toHaveLength(1000);
    expect(keysOf(second.items)).toEqual(["orgs/org1/reports/rec1/1000.pdf"]);
    expect(second.cursor).toBeUndefined();
  });

  it("deletes the files of both pages and keeps the longer sibling", async () => {
    const storage = createScopedStorage(createLocalStorage(root));

    expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(1001);

    const left = await storage.listObjects(A, "reports");
    expect(keysOf(left.items)).toEqual(["orgs/org1/reports/rec10/d.pdf"]);
  });
});
