import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const POOL_SIZE = 2;

vi.hoisted(() => {
  process.env.DATABASE_POOL_MAX = "2";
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
import { saveUpload } from "../../api";
import {
  closeStorage,
  inRequestOf,
  openWorld,
  ORG_A,
  personOf,
  releaseStalledStreams,
  stalledStream,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_IDS = [
  "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11",
  "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c12",
];

let world: UploadWorld;

beforeEach(async () => {
  world = await openWorld();
});

afterEach(() => {
  releaseStalledStreams();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

// WHY: Prisma gives up on a full pool after 10 seconds, so a failure is an error and not a hang.
it.each([
  ["with an id", FILE_IDS],
  ["without an id", [undefined, undefined]],
])(
  "saves %s leave the database free while their streams stall",
  async (_name, ids) => {
    const files = ids.map(() => stalledStream());
    const saves = Promise.allSettled(
      ids.map((id, index) =>
        inRequestOf(personOf(world.anna), (context) =>
          saveUpload(context, {
            purpose: "scan",
            fileName: "scan.pdf",
            content: files[index]!.content,
            id,
          }),
        ),
      ),
    );
    await Promise.all(files.map(({ stalled }) => stalled));

    const [answer] = await Promise.allSettled([
      prisma.member.count({ where: { organizationId: ORG_A } }),
    ]);
    releaseStalledStreams();
    const results = await saves;

    expect(files).toHaveLength(POOL_SIZE);
    expect(answer).toEqual({ status: "fulfilled", value: 3 });
    expect(results).toMatchObject([
      { status: "fulfilled", value: { ok: true } },
      { status: "fulfilled", value: { ok: true } },
    ]);
  },
  30_000,
);
