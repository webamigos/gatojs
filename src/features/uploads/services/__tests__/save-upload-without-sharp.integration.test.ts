import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("sharp", () => {
  throw new Error('Could not load the "sharp" module');
});
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { recordingUploadsRegistry } =
    await import("./server-upload-registry.fixture");
  return recordingUploadsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { saveUpload } from "../../api";
import {
  allUploads,
  closeStorage,
  inRequestOf,
  openWorld,
  ORG_A,
  personOf,
  type UploadWorld,
} from "./server-upload-world.fixture";

const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 2, 0, 0, 0,
]);

let world: UploadWorld;
let logs: LogCapture;

beforeEach(async () => {
  world = await openWorld();
  logs = captureLogs({ level: "error" });
});

afterEach(() => {
  logs.restore();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saveUpload where images cannot be resized", () => {
  it("answers uploads.resize-unavailable, stores nothing and logs no private data", async () => {
    const saved = await inRequestOf(personOf(world.anna), (context) =>
      saveUpload(context, {
        purpose: "avatar",
        fileName: "anna-nowak-passport.png",
        content: PNG,
      }),
    );

    expect(saved).toEqual({ ok: false, code: "uploads.resize-unavailable" });
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "error",
      message: "upload image cannot be resized",
    });
    expect(logs.records[0]?.attributes).toEqual({
      organizationId: ORG_A,
      purpose: "avatar",
      "err.type": "ResizeUnavailableError",
      "err.message": "Images cannot be resized in this process",
      "err.stacktrace": expect.any(String),
    });
    const logged = JSON.stringify(logs.records);
    expect(logged).not.toContain("anna-nowak");
    expect(logged).not.toContain(world.anna);
  });
});
