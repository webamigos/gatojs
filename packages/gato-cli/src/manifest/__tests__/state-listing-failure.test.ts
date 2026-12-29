import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readState } from "../state.js";

const listing = vi.hoisted(() => ({ failingDir: null as string | null }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...original,
    readdir: async (...args: Parameters<typeof original.readdir>) => {
      if (args[0] === listing.failingDir) {
        throw Object.assign(new Error("EACCES: permission denied, scandir"), {
          code: "EACCES",
        });
      }
      return original.readdir(...args);
    },
  };
});

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "gato-state-listing-"));
});

afterEach(async () => {
  listing.failingDir = null;
  await rm(tmp, { recursive: true, force: true });
});

describe("readState: a folder without .gato/state.json", () => {
  it("rejects with the EACCES error when the folder cannot be listed", async () => {
    listing.failingDir = tmp;
    await expect(readState(tmp)).rejects.toMatchObject({
      code: "EACCES",
      message: "EACCES: permission denied, scandir",
    });
  });

  it("rejects with the missing state message when the folder can be listed", async () => {
    await expect(readState(tmp)).rejects.toThrow(
      `No .gato/state.json in ${tmp}; this is not a GatoJS project`,
    );
  });
});
