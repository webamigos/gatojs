import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./contract-store.fixture")).fakePrisma,
}));
vi.mock("@/server-registry.generated", async () => ({
  auditSinks: [(await import("./contract-store.fixture")).recordingSink],
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { runInImportScope } from "@/shared/lib/import/import-scope";
import { runArchive, runRestore } from "../run-archive";
import {
  annaInA,
  BASIA,
  ORG_A,
  resetStore,
  store,
  type ContractRow,
} from "./contract-store.fixture";

type Definition = Parameters<typeof runArchive>[0];
type Within = Parameters<typeof runArchive>[3];

const ACTIVE = "01a27925-0900-7000-8000-000000000001";
const ARCHIVED = "01a27925-0900-7000-8000-000000000002";

const ROWS: ContractRow[] = [
  {
    id: ACTIVE,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
  {
    id: ARCHIVED,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: "2027-01-04T10:00:00.000000Z",
    archivedById: BASIA,
    archiveReason: "Older",
  },
];

const definition = {
  key: "contracts.contract",
  model: "Contract",
  reason: "required",
} as unknown as Definition;

const within = vi.fn<Within>(async () => undefined);

const archive = (reason?: string) =>
  runArchive(definition, annaInA, { recordId: ACTIVE, reason }, within);
const restore = () =>
  runRestore(definition, annaInA, { recordId: ARCHIVED }, within);

const ARCHIVE_REFUSED = {
  name: "ImportSideEffectError",
  message:
    "runArchive is not allowed in an import: write the archive columns (archivedAt, archivedById, archiveReason) with the tx of the step",
};
const RESTORE_REFUSED = {
  name: "ImportSideEffectError",
  message:
    "runRestore is not allowed in an import: write the archive columns (archivedAt, archivedById, archiveReason) with the tx of the step",
};

beforeEach(() => {
  resetStore(ROWS);
});

describe.each([true, false])("in an import with dryRun: %s", (dryRun) => {
  it.each([
    ["runArchive", () => archive("Duplicate"), ARCHIVE_REFUSED],
    ["runArchive without its reason", () => archive(), ARCHIVE_REFUSED],
    ["runRestore", restore, RESTORE_REFUSED],
  ])(
    "%s is refused before the first query and says what to do",
    async (_what, run, refusal) => {
      const outcome: unknown = await runInImportScope(
        { dryRun },
        async (): Promise<unknown> => run(),
      ).catch((error: unknown) => error);

      expect(outcome).toBeInstanceOf(Error);
      expect(outcome).toMatchObject(refusal);
      expect(store.steps).toEqual([]);
      expect(store.queries).toEqual([]);
      expect(store.rows).toEqual(ROWS);
      expect(store.audits).toEqual([]);
      expect(within).not.toHaveBeenCalled();
    },
  );
});

describe("next to an import that waits", () => {
  it("runArchive and runRestore still work", async () => {
    const held = Promise.withResolvers<void>();
    const running = runInImportScope({ dryRun: true }, () => held.promise);

    const outcomes = [await archive("Duplicate"), await restore()];
    held.resolve();
    await running;

    expect(outcomes).toEqual([
      { success: true, data: { recordId: ACTIVE } },
      { success: true, data: { recordId: ARCHIVED } },
    ]);
    expect(store.audits).toMatchObject([
      { action: "record.archived", entityId: ACTIVE },
      { action: "record.restored", entityId: ARCHIVED },
    ]);
  });
});
