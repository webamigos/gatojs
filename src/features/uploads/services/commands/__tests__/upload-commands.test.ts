// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CommandContext,
  RegisteredCommandHook,
} from "@/shared/lib/commands/define-command";

const UPLOAD_ID = "11111111-1111-4111-8111-111111111111";
const FOREIGN_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ORG_ID = "33333333-3333-4333-8333-333333333333";

interface Row {
  id: string;
  organizationId: string;
  uploadedById: string | null;
  key: string;
  fileName: string;
  purpose: string;
  size: number;
}

const {
  mockGetOrgContext,
  mockDeleteObject,
  mockTrackAudit,
  mockLogger,
  uploadStore,
  prismaFake,
  intlState,
} = vi.hoisted(() => {
  const uploadStore = { rows: [] as Row[] };
  const matches = (
    row: Row,
    where: Record<string, unknown> | undefined,
  ): boolean =>
    Object.entries(where ?? {}).every(([field, value]) =>
      field === "AND"
        ? (value as Record<string, unknown>[]).every((part) =>
            matches(row, part),
          )
        : (row as unknown as Record<string, unknown>)[field] === value,
    );
  const find = async (args: { where?: Record<string, unknown> }) =>
    uploadStore.rows.find((row) => matches(row, args.where)) ?? null;
  const findOrThrow = async (args: { where?: Record<string, unknown> }) => {
    const row = await find(args);
    if (!row) {
      throw new Error("Record not found");
    }
    return row;
  };
  const removeWhere = (where: Record<string, unknown> | undefined) => {
    const before = uploadStore.rows.length;
    uploadStore.rows = uploadStore.rows.filter((row) => !matches(row, where));
    return before - uploadStore.rows.length;
  };
  const upload = {
    findFirst: vi.fn(find),
    findUnique: vi.fn(find),
    findFirstOrThrow: vi.fn(findOrThrow),
    findUniqueOrThrow: vi.fn(findOrThrow),
    delete: vi.fn(async (args: { where: Record<string, unknown> }) => {
      const row = await findOrThrow(args);
      removeWhere(args.where);
      return row;
    }),
    deleteMany: vi.fn(async (args: { where?: Record<string, unknown> }) => ({
      count: removeWhere(args.where),
    })),
  };
  const prismaFake: Record<string, unknown> = { upload };
  prismaFake.$transaction = async (
    work: ((tx: unknown) => Promise<unknown>) | Promise<unknown>[],
  ) => (typeof work === "function" ? work(prismaFake) : Promise.all(work));
  return {
    mockGetOrgContext: vi.fn(),
    mockDeleteObject: vi.fn(),
    mockTrackAudit: vi.fn(),
    mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    uploadStore,
    prismaFake,
    intlState: {
      locale: "pl" as "pl" | "en",
      failTranslations: false,
      translationCalls: 0,
    },
  };
});

const { hookStore, emittedEvents } = vi.hoisted(() => ({
  hookStore: { entries: [] as RegisteredCommandHook[] },
  emittedEvents: [] as unknown[],
}));

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      archivist: {
        base: "member",
        label: { en: "Archivist", pl: "Archiwista" },
        permissions: ["uploads.view-all"],
      },
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowa" },
        permissions: ["uploads.delete-others"],
      },
    },
  },
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
const { scopeCheck } = vi.hoisted(() => ({
  scopeCheck: { failure: null as Error | null },
}));

vi.mock("@/features/storage/api", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/storage/api")>();
  return {
    ...actual,
    deleteObject: mockDeleteObject,
    assertKeyInScope: (...args: Parameters<typeof actual.assertKeyInScope>) => {
      if (scopeCheck.failure !== null) {
        throw scopeCheck.failure;
      }
      actual.assertKeyInScope(...args);
    },
  };
});
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } = await import("./uploads-intl-fixture");
  return createUploadsIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules.generated", () => ({
  modules: [{ key: "uploads", nav: [], routePrefixes: [] }],
}));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: hookStore.entries,
    moduleEvents: [
      {
        module: "uploads",
        value: { "uploads.deleted": z.object({ uploadId: z.string() }) },
      },
    ],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.deleted": {
            id: "probe.record",
            run: (event: unknown) => {
              emittedEvents.push(event);
            },
          },
        },
      },
    ],
  };
});

import { DomainError } from "@/shared/utils/error-handling";
import {
  InvalidStorageKeyError,
  StorageScopeError,
} from "@/features/storage/api";
import { deleteUploadCommand } from "../upload-commands";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const MEMBER_CONTEXT = {
  userId: "user-1",
  organizationId: "org-1",
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
};

const SERVICE_MODE_ERROR = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Potwierdź zmianę w trybie serwisowym",
};

const NO_PERMISSION_ERROR = {
  success: false,
  code: "uploads.delete-denied",
  error: "Brak uprawnień do usunięcia pliku",
};

const DELETE_FAILED_ERROR = {
  success: false,
  code: "uploads.delete-failed",
  error: "Nie udało się usunąć pliku",
};

const NOT_FOUND_ERROR = {
  success: false,
  code: "uploads.not-found",
  error: "Nie znaleziono pliku",
};

function seedRows(): void {
  uploadStore.rows = [
    {
      id: UPLOAD_ID,
      organizationId: "org-1",
      uploadedById: "user-1",
      key: "orgs/org-1/editor-image/own.jpg",
      fileName: "own.jpg",
      purpose: "editor-image",
      size: 10,
    },
    {
      id: FOREIGN_ID,
      organizationId: "org-1",
      uploadedById: "user-2",
      key: "orgs/org-1/editor-image/foreign.jpg",
      fileName: "foreign.jpg",
      purpose: "editor-image",
      size: 20,
    },
    {
      id: OTHER_ORG_ID,
      organizationId: "org-2",
      uploadedById: "user-3",
      key: "orgs/org-2/editor-image/other.jpg",
      fileName: "other.jpg",
      purpose: "editor-image",
      size: 30,
    },
  ];
}

function remainingIds(): string[] {
  return uploadStore.rows.map((row) => row.id);
}

function expectNothingDeleted(): void {
  expect(uploadStore.rows).toHaveLength(3);
  expect(mockDeleteObject).not.toHaveBeenCalled();
  expect(mockTrackAudit).not.toHaveBeenCalled();
}

beforeEach(() => {
  intlState.locale = "pl";
  intlState.failTranslations = false;
  seedRows();
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
  mockDeleteObject.mockReset();
  mockDeleteObject.mockResolvedValue(undefined);
  mockTrackAudit.mockReset();
  mockTrackAudit.mockResolvedValue(undefined);
  mockLogger.warn.mockReset();
  mockLogger.error.mockReset();
});

beforeEach(() => {
  hookStore.entries.length = 0;
  emittedEvents.length = 0;
  scopeCheck.failure = null;
});

describe("deleteUploadCommand", () => {
  it("autor z rolą member usuwa swój plik: rekord, obiekt i wpis audytu", async () => {
    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([FOREIGN_ID, OTHER_ORG_ID]);
    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject).toHaveBeenCalledWith(
      { kind: "organization", organizationId: "org-1" },
      "orgs/org-1/editor-image/own.jpg",
    );
    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
    expect(mockTrackAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-1",
        actorUserId: "user-1",
        action: "upload.deleted",
        entityType: "upload",
        entityId: UPLOAD_ID,
      }),
    );
  });

  it("a member deleting another person's file gets not found and nothing is deleted", async () => {
    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it.each(["owner", "admin"])(
    "%s usuwa cudzy plik własnej organizacji",
    async (orgRole) => {
      mockGetOrgContext.mockResolvedValue({ ...MEMBER_CONTEXT, orgRole });

      const result = await deleteUploadCommand({ id: FOREIGN_ID });

      expect(result).toEqual({ success: true });
      expect(remainingIds()).toEqual([UPLOAD_ID, OTHER_ORG_ID]);
      expect(mockDeleteObject).toHaveBeenCalledWith(
        { kind: "organization", organizationId: "org-1" },
        "orgs/org-1/editor-image/foreign.jpg",
      );
      expect(mockTrackAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "upload.deleted",
          entityId: FOREIGN_ID,
        }),
      );
    },
  );

  it("trackAudit dostaje dokładne dane usuniętego pliku i aktora z kontekstu", async () => {
    await deleteUploadCommand({ id: UPLOAD_ID });

    expect(mockTrackAudit).toHaveBeenCalledWith({
      organizationId: "org-1",
      actorUserId: "user-1",
      serviceMode: false,
      action: "upload.deleted",
      entityType: "upload",
      entityId: UPLOAD_ID,
      oldData: {
        purpose: "editor-image",
        key: "orgs/org-1/editor-image/own.jpg",
        size: 10,
      },
    });
  });

  it.each(["admin", "superadmin"])(
    "globalny %s będący zwykłym memberem organizacji usuwa cudzy plik",
    async (userRole) => {
      mockGetOrgContext.mockResolvedValue({
        ...MEMBER_CONTEXT,
        orgRole: "member",
        userRole,
      });

      const result = await deleteUploadCommand({ id: FOREIGN_ID });

      expect(result).toEqual({ success: true });
      expect(remainingIds()).toEqual([UPLOAD_ID, OTHER_ORG_ID]);
      expect(mockDeleteObject).toHaveBeenCalledWith(
        { kind: "organization", organizationId: "org-1" },
        "orgs/org-1/editor-image/foreign.jpg",
      );
    },
  );

  it.each(["member", "admin", "owner"])(
    "%s z kontekstu A nie usuwa pliku organizacji B",
    async (orgRole) => {
      mockGetOrgContext.mockResolvedValue({
        ...MEMBER_CONTEXT,
        userId: "user-3",
        orgRole,
      });

      const result = await deleteUploadCommand({ id: OTHER_ORG_ID });

      expect(result).toEqual(NOT_FOUND_ERROR);
      expectNothingDeleted();
    },
  );

  it.each(["admin", "superadmin"])(
    "a global %s gets not found for a file of another organization",
    async (userRole) => {
      mockGetOrgContext.mockResolvedValue({ ...MEMBER_CONTEXT, userRole });

      const result = await deleteUploadCommand({ id: OTHER_ORG_ID });

      expect(result).toEqual(NOT_FOUND_ERROR);
      expectNothingDeleted();
      expect(emittedEvents).toEqual([]);
    },
  );

  it("odrzuca id, które nie jest uuid, i nic nie usuwa", async () => {
    const result = await deleteUploadCommand({ id: "nie-uuid" });

    expect(result.success).toBe(false);
    expectNothingDeleted();
  });

  it.each([null, undefined, "tekst", 5, {}, { id: 5 }])(
    "odrzuca niepoprawne wejście %j i nic nie usuwa",
    async (input) => {
      const result = await deleteUploadCommand(input);

      expect(result.success).toBe(false);
      expectNothingDeleted();
    },
  );

  it.each(["member", "admin", "owner"])(
    "%s gets not found for an id that does not exist",
    async (orgRole) => {
      mockGetOrgContext.mockResolvedValue({ ...MEMBER_CONTEXT, orgRole });

      const result = await deleteUploadCommand({
        id: "44444444-4444-4444-8444-444444444444",
      });

      expect(result).toEqual(NOT_FOUND_ERROR);
      expectNothingDeleted();
    },
  );

  it("w trybie serwisowym bez potwierdzenia zwraca błąd i nic nie usuwa", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
      serviceMode: true,
    });

    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expectNothingDeleted();
  });

  it("w trybie serwisowym z potwierdzeniem aktywnej organizacji usuwa plik", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
      serviceMode: true,
    });

    const result = await deleteUploadCommand(
      { id: FOREIGN_ID },
      { serviceModeConfirmed: true, organizationId: "org-1" },
    );

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([UPLOAD_ID, OTHER_ORG_ID]);
  });

  it("potwierdzenie innej organizacji kończy się błędem potwierdzenia", async () => {
    const result = await deleteUploadCommand(
      { id: UPLOAD_ID },
      { serviceModeConfirmed: true, organizationId: "org-2" },
    );

    expect(result).toEqual(SERVICE_MODE_ERROR);
    expectNothingDeleted();
  });

  it("błąd deleteObject nie cofa usunięcia rekordu i jest zalogowany", async () => {
    mockDeleteObject.mockRejectedValue(new Error("storage down"));

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([FOREIGN_ID, OTHER_ORG_ID]);
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it("logs a failed deleteObject with the error and the deleted row's key and still succeeds", async () => {
    const storageError = new Error("storage down");
    mockDeleteObject.mockRejectedValue(storageError);

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(mockLogger.error).toHaveBeenCalledWith(
      "upload deleteObject failed",
      {
        organizationId: "org-1",
        uploadId: UPLOAD_ID,
        key: "orgs/org-1/editor-image/own.jpg",
        err: storageError,
      },
    );
  });

  it.each([
    [
      "InvalidStorageKeyError",
      "orgs/org-1/profile_image/own.jpg",
      new InvalidStorageKeyError(),
    ],
    [
      "StorageScopeError",
      "orgs/org-2/editor-image/own.jpg",
      new StorageScopeError(),
    ],
  ])(
    "keeps the row and fails with uploads.delete-failed when the key is rejected with %s",
    async (_name, key, rejection) => {
      uploadStore.rows[0]!.key = key;

      const result = await deleteUploadCommand({ id: UPLOAD_ID });

      expect(result).toEqual(DELETE_FAILED_ERROR);
      expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
      expect(mockDeleteObject).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(emittedEvents).toEqual([]);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "upload key rejected by storage scope",
        { organizationId: "org-1", uploadId: UPLOAD_ID, err: rejection },
      );
    },
  );

  it("an unexpected error from the scope check is not reported as a rejected key and deletes nothing", async () => {
    const unexpected = new Error("scope check crashed");
    scopeCheck.failure = unexpected;

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(DELETE_FAILED_ERROR);
    expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(emittedEvents).toEqual([]);
    expect(mockLogger.error.mock.calls).toStrictEqual([
      ["uploads.delete-failed", { err: unexpected }],
    ]);
  });

  it("a DomainError from the scope check reaches the caller with its own code", async () => {
    scopeCheck.failure = new DomainError("uploads.delete-denied", {
      code: "uploads.delete-denied",
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(NO_PERMISSION_ERROR);
    expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("reports the rejected key failure as uploads.delete-failed in English", async () => {
    intlState.locale = "en";
    uploadStore.rows[0]!.key = "orgs/org-2/editor-image/own.jpg";

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({
      success: false,
      code: "uploads.delete-failed",
      error: "Could not delete the file",
    });
    expect(remainingIds()).toContain(UPLOAD_ID);
  });

  it("deletes the row, audits and emits the event when the provider fails with an unrelated error", async () => {
    mockDeleteObject.mockRejectedValue(new Error("storage down"));

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([FOREIGN_ID, OTHER_ORG_ID]);
    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
    expect(emittedEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "uploads.deleted",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "user-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { uploadId: UPLOAD_ID },
      },
    ]);
  });

  it("a double call: the second one gets not found and does not call deleteObject again", async () => {
    await deleteUploadCommand({ id: UPLOAD_ID });
    const second = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(second).toEqual(NOT_FOUND_ERROR);
    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
  });
});

describe("deleteUploadCommand error codes", () => {
  it("a member deleting another member's file gets uploads.not-found in English", async () => {
    intlState.locale = "en";

    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual({
      success: false,
      code: "uploads.not-found",
      error: "The file was not found",
    });
    expectNothingDeleted();
  });

  it("a missing file gets uploads.not-found in English", async () => {
    intlState.locale = "en";

    const result = await deleteUploadCommand({
      id: "44444444-4444-4444-8444-444444444444",
    });

    expect(result).toEqual({
      success: false,
      code: "uploads.not-found",
      error: "The file was not found",
    });
  });

  it("a file of another organization gets uploads.not-found and stays in place", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      userId: "user-3",
      orgRole: "owner",
    });

    const result = await deleteUploadCommand({ id: OTHER_ORG_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expectNothingDeleted();
  });

  it("a failing record delete gets uploads.delete-failed in both languages", async () => {
    const deleteMany = (
      prismaFake.upload as { deleteMany: ReturnType<typeof vi.fn> }
    ).deleteMany;
    deleteMany.mockRejectedValueOnce(new Error("db down"));

    const polish = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(polish).toEqual(DELETE_FAILED_ERROR);
    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(emittedEvents).toEqual([]);

    intlState.locale = "en";
    deleteMany.mockRejectedValueOnce(new Error("db down"));

    const english = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(english).toEqual({
      success: false,
      code: "uploads.delete-failed",
      error: "Could not delete the file",
    });
  });

  it("an invalid id falls back to uploads.delete-failed", async () => {
    const result = await deleteUploadCommand({ id: "nie-uuid" });

    expect(result).toEqual(DELETE_FAILED_ERROR);
  });

  it("service mode without confirmation returns the core code in English", async () => {
    intlState.locale = "en";
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
      serviceMode: true,
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expectNothingDeleted();
  });
});

describe("deleteUploadCommand on an upload whose uploader was removed", () => {
  const ORPHAN_ID = "55555555-5555-4555-8555-555555555555";

  beforeEach(() => {
    uploadStore.rows.push({
      id: ORPHAN_ID,
      organizationId: "org-1",
      uploadedById: null,
      key: "orgs/org-1/editor-image/orphan.jpg",
      fileName: "orphan.jpg",
      purpose: "editor-image",
      size: 40,
    });
  });

  it("answers not found to an org member and keeps the row, object and audit untouched", async () => {
    const result = await deleteUploadCommand({ id: ORPHAN_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expect(remainingIds()).toEqual([
      UPLOAD_ID,
      FOREIGN_ID,
      OTHER_ORG_ID,
      ORPHAN_ID,
    ]);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it.each(["owner", "admin"])(
    "lets an org %s delete it through uploads.delete-others",
    async (orgRole) => {
      mockGetOrgContext.mockResolvedValue({ ...MEMBER_CONTEXT, orgRole });

      const result = await deleteUploadCommand({ id: ORPHAN_ID });

      expect(result).toEqual({ success: true });
      expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
      expect(mockDeleteObject).toHaveBeenCalledWith(
        { kind: "organization", organizationId: "org-1" },
        "orgs/org-1/editor-image/orphan.jpg",
      );
    },
  );

  it("lets a global superadmin who is a plain org member delete it", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      userRole: "superadmin",
    });

    const result = await deleteUploadCommand({ id: ORPHAN_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
  });
});

describe("deleteUploadCommand for a role of the project", () => {
  const NOBODY_ID = "66666666-6666-4666-8666-666666666666";

  it("a role with uploads.view-all alone sees another person's file and is refused with uploads.delete-denied", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "archivist",
    });

    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual(NO_PERMISSION_ERROR);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it("a role with uploads.view-all alone is refused with uploads.delete-denied for a file without an uploader", async () => {
    uploadStore.rows[1] = {
      ...uploadStore.rows[1]!,
      id: NOBODY_ID,
      uploadedById: null,
    };
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "archivist",
    });

    const result = await deleteUploadCommand({ id: NOBODY_ID });

    expect(result).toEqual(NO_PERMISSION_ERROR);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it("a role with uploads.view-all alone deletes the own file", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "archivist",
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([FOREIGN_ID, OTHER_ORG_ID]);
  });

  it("a role with uploads.delete-others alone gets not found for another person's file", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "accountant",
    });

    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });
});

describe("deleteUploadCommand through runCommand: events and before hooks", () => {
  it("a successful delete emits one uploads.deleted with the upload id and the context origin", async () => {
    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(emittedEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "uploads.deleted",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "user-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { uploadId: UPLOAD_ID },
      },
    ]);
  });

  it("a delete of a file that the member cannot see emits no event", async () => {
    const result = await deleteUploadCommand({ id: FOREIGN_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expect(emittedEvents).toEqual([]);
  });

  it("a missing upload returns not found and emits no event", async () => {
    const result = await deleteUploadCommand({
      id: "44444444-4444-4444-8444-444444444444",
    });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expect(emittedEvents).toEqual([]);
  });

  it("an upload of another organization returns not found and emits no event", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
    });

    const result = await deleteUploadCommand({ id: OTHER_ORG_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expect(emittedEvents).toEqual([]);
  });

  it("service mode without a confirmation emits no event", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
      serviceMode: true,
    });

    await deleteUploadCommand({ id: UPLOAD_ID });

    expect(emittedEvents).toEqual([]);
  });

  it("a before hook on uploads.delete receives the parsed { id } and the frozen context", async () => {
    const seen: { input: unknown; context: CommandContext }[] = [];
    hookStore.entries.push({
      module: "uploads",
      command: "uploads.delete",
      hook: {
        id: "uploads.probe",
        before: (input, context) => {
          seen.push({ input: { ...input }, context });
        },
      },
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID, extra: "x" });

    expect(result).toEqual({ success: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.input).toStrictEqual({ id: UPLOAD_ID });
    expect(seen[0]!.context).toEqual(MEMBER_CONTEXT);
    expect(Object.isFrozen(seen[0]!.context)).toBe(true);
  });

  it("a before hook vetoing with DomainError returns its message and deletes nothing", async () => {
    hookStore.entries.push({
      module: "uploads",
      command: "uploads.delete",
      hook: {
        id: "uploads.veto",
        before: () => {
          throw new DomainError("This file is attached to an issued invoice");
        },
      },
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({
      success: false,
      error: "This file is attached to an issued invoice",
    });
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it("a before hook swapping in another organization's upload id deletes nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
    });
    hookStore.entries.push({
      module: "uploads",
      command: "uploads.delete",
      hook: { id: "uploads.swap", before: () => ({ id: OTHER_ORG_ID }) },
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it("a before hook swapping a member's own upload id for another member's upload returns not found", async () => {
    hookStore.entries.push({
      module: "uploads",
      command: "uploads.delete",
      hook: { id: "uploads.swap", before: () => ({ id: FOREIGN_ID }) },
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(NOT_FOUND_ERROR);
    expect(remainingIds()).toEqual([UPLOAD_ID, FOREIGN_ID, OTHER_ORG_ID]);
    expectNothingDeleted();
    expect(emittedEvents).toEqual([]);
  });

  it("a before hook swapping in another own-organization upload id deletes that upload", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
    });
    hookStore.entries.push({
      module: "uploads",
      command: "uploads.delete",
      hook: { id: "uploads.swap", before: () => ({ id: FOREIGN_ID }) },
    });

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(remainingIds()).toEqual([UPLOAD_ID, OTHER_ORG_ID]);
    expect(emittedEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "uploads.deleted",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "user-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { uploadId: FOREIGN_ID },
      },
    ]);
  });
});
