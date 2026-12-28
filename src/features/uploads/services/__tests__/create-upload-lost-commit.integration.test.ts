import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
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
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } =
    await import("../commands/__tests__/uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import { createSession } from "@/test/integration/database";
import { createUpload } from "../commands/create-upload";
import { endDatabaseOutage, loseNextCommit } from "./lost-commit.fixture";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  closeStorage,
  filesOfRows,
  INVOICE,
  openWorld,
  ORG_A,
  type UploadWorld,
} from "./server-upload-world.fixture";

let world: UploadWorld;

function invoiceForm(): FormData {
  const form = new FormData();
  form.set(
    "file",
    new File([INVOICE], "invoice.pdf", { type: "application/pdf" }),
  );
  form.set("purpose", "document");
  return form;
}

beforeEach(async () => {
  world = await openWorld();
  const session = await createSession({
    userId: world.anna,
    activeOrganizationId: ORG_A,
  });
  currentSession.value = {
    user: { id: world.anna, role: "user" },
    session: { id: session.id, activeOrganizationId: ORG_A },
  };
});

afterEach(() => {
  endDatabaseOutage();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("createUpload when the answer to the commit is lost", () => {
  it("answers 201, keeps the file and announces it once", async () => {
    const outage = loseNextCommit({ committed: true });

    const answer = await createUpload(invoiceForm());

    expect(outage.commitsLost()).toBe(1);
    expect(answer.status).toBe(201);
    const [row] = await allUploads();
    expect(await filesOfRows(world.storage)).toEqual([
      { id: row?.id, fileName: "invoice.pdf", text: "%PDF-1.7\ninvoice 17" },
    ]);
    expect(delivered).toMatchObject([
      { name: "uploads.created", payload: { uploadId: row?.id } },
    ]);
    expect(audited).toMatchObject([
      { action: "upload.created", entityId: row?.id },
    ]);
  });

  it("answers 500 and removes the file when the row was not committed", async () => {
    const outage = loseNextCommit({ committed: false });

    const answer = await createUpload(invoiceForm());

    expect(outage.commitsLost()).toBe(1);
    expect(answer.status).toBe(500);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(delivered).toEqual([]);
    expect(audited).toEqual([]);
  });
});
