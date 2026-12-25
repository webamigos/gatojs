// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytes,
  closedSource,
} from "../services/__tests__/object-stream-contract";
import {
  CSV,
  KEY,
  openLinksWorld,
  paramsOf,
  putRequest,
  tokenOf,
} from "./links-world";

type FileSystem = typeof import("node:fs/promises");
type Faults = Partial<Pick<FileSystem, "link" | "writeFile">>;

const { faults } = vi.hoisted(() => ({ faults: {} as Faults }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<FileSystem>();
  const faulty = {
    ...actual,
    link: (...args: Parameters<FileSystem["link"]>) =>
      (faults.link ?? actual.link)(...args),
    writeFile: (...args: Parameters<FileSystem["writeFile"]>) =>
      (faults.writeFile ?? actual.writeFile)(...args),
  };
  return { ...faulty, default: faulty };
});
vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "storage", nav: [], routePrefixes: [] }],
}));
vi.mock("@/env", () => ({
  env: {
    get APP_URL() {
      return process.env.APP_URL;
    },
    get BETTER_AUTH_SECRET() {
      return process.env.BETTER_AUTH_SECRET;
    },
  },
}));

const actual = await vi.importActual<FileSystem>("node:fs/promises");

let world: Awaited<ReturnType<typeof openLinksWorld>>;
let putThreeBytes: () => Promise<unknown>;

beforeEach(async () => {
  world = await openLinksWorld();
  const { api, org1, route } = await world.load();
  const token = tokenOf((await api.createWriteLink(org1, KEY, CSV)).url);
  putThreeBytes = () =>
    route
      .PUT(
        putRequest(token, closedSource(bytes("ab"), bytes("c")), {
          "Content-Type": "text/csv",
          "Content-Length": "3",
        }),
        paramsOf(token),
      )
      .then(
        (response) => response.status,
        (error: unknown) => error,
      );
});

afterEach(async () => {
  delete faults.link;
  delete faults.writeFile;
  await world.close();
});

function diskError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

describe("PUT with a write link when the disk fails", () => {
  it("passes on the error of a volume without hard links, and stores nothing", async () => {
    const noHardLinks = diskError("EPERM");
    faults.link = () => Promise.reject(noHardLinks);

    expect(await putThreeBytes()).toBe(noHardLinks);

    expect(await world.files()).toEqual([]);
    delete faults.link;
    expect(await putThreeBytes()).toBe(200);
  });

  it("passes on the error of a full disk, and stores nothing", async () => {
    const diskFull = diskError("ENOSPC");
    faults.writeFile = async (file) => {
      await actual.writeFile(file, "a");
      throw diskFull;
    };

    expect(await putThreeBytes()).toBe(diskFull);

    expect(await world.files()).toEqual([]);
    delete faults.writeFile;
    expect(await putThreeBytes()).toBe(200);
  });
});
