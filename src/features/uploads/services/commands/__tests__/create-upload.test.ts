// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockUploadCreate,
  mockPutObject,
  mockDeleteObject,
  mockTrackAudit,
  mockRedirect,
  mockLoggerError,
  prepareFailure,
  intlState,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockUploadCreate: vi.fn(),
  mockPutObject: vi.fn(),
  mockDeleteObject: vi.fn(),
  mockTrackAudit: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockLoggerError: vi.fn(),
  prepareFailure: { value: null as Error | null },
  intlState: {
    locale: "pl" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("../../prepare-upload-body", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../prepare-upload-body")>();
  return {
    ...actual,
    prepareUploadBody: (
      ...args: Parameters<typeof actual.prepareUploadBody>
    ) => {
      if (prepareFailure.value) {
        throw prepareFailure.value;
      }
      return actual.prepareUploadBody(...args);
    },
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
    upload: { create: mockUploadCreate },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work({ upload: { create: mockUploadCreate } }),
  },
}));
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  putObject: mockPutObject,
  deleteObject: mockDeleteObject,
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: mockLoggerError, info: vi.fn() },
}));
vi.mock("@/modules.data.generated", () => ({
  modules: [
    {
      key: "uploads",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [
        {
          key: "editor-image",
          mimeTypes: ["image/jpeg", "image/png", "image/webp"],
          maxBytes: 5 * 1024 * 1024,
          visibility: "public",
          resizeImage: { maxWidth: 1200 },
        },
        {
          key: "private-scan",
          mimeTypes: ["image/png"],
          maxBytes: 5 * 1024 * 1024,
          visibility: "organization",
        },
        {
          key: "profile_image",
          mimeTypes: ["image/png"],
          maxBytes: 5 * 1024 * 1024,
          visibility: "public",
        },
      ],
    },
  ],
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleEvents: [
    {
      module: "uploads",
      value: (await import("@/features/uploads/events")).events,
    },
  ],
  moduleSubscribers: [],
  moduleJobs: [],
  jobRuntimes: [],
}));

import { createUpload } from "../create-upload";
import { readOrgContextForApi as readFromModule } from "@/shared/lib/auth/api-org-context";

async function makePng(width = 40, height = 30): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 10, g: 120, b: 200 },
      },
    })
      .png()
      .toBuffer(),
  );
}

function formWith(
  fields: Record<string, string | File | Uint8Array>,
  fileName = "photo.png",
): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value instanceof Uint8Array) {
      form.set(
        name,
        new File([new Uint8Array(value)], fileName, { type: "image/png" }),
      );
    } else {
      form.set(name, value);
    }
  }
  return form;
}

function signIn(input: {
  userId?: string;
  organizationId?: string | null;
  userRole?: string;
  memberRole?: string | null;
}) {
  mockGetSession.mockResolvedValue({
    user: { id: input.userId ?? "user-1", role: input.userRole ?? "user" },
    session: {
      activeOrganizationId:
        input.organizationId === undefined ? "org-a" : input.organizationId,
    },
  });
  const memberRole =
    input.memberRole === undefined ? "owner" : input.memberRole;
  mockMemberFindFirst.mockResolvedValue(
    memberRole === null
      ? null
      : { role: memberRole, organization: { timezone: null } },
  );
  mockOrganizationFindUnique.mockResolvedValue({ id: "org-a", timezone: null });
}

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function uploadIdFromKey(key: string): string {
  const match = /^orgs\/org-a\/editor-image\/([0-9a-f-]{36})\.jpg$/.exec(key);
  expect(match).not.toBeNull();
  return match![1]!;
}

const ORG_SCOPE_A = { kind: "organization", organizationId: "org-a" };

beforeEach(() => {
  intlState.failTranslations = false;
  prepareFailure.value = null;
  mockPutObject.mockResolvedValue(undefined);
  mockDeleteObject.mockResolvedValue(undefined);
  mockTrackAudit.mockResolvedValue(undefined);
  mockUploadCreate.mockImplementation(async (args: { data: object }) => ({
    ...args.data,
    createdAt: new Date("2026-03-01T12:00:00.000Z"),
  }));
  signIn({});
});

describe("readOrgContextForApi", () => {
  it("zwraca kontekst organizacji dla członka", async () => {
    signIn({ memberRole: "member" });

    const result = await readFromModule();

    expect(result).toEqual({
      ok: true,
      context: {
        userId: "user-1",
        organizationId: "org-a",
        orgRole: "member",
        memberRole: "member",
        userRole: "user",
        serviceMode: false,
        timezone: "UTC",
        impersonatedBy: null,
      },
    });
  });

  it("zwraca 401 bez sesji i nie przekierowuje", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await readFromModule();

    expect(result).toEqual({ ok: false, status: 401 });
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("zwraca 403, gdy sesja nie ma aktywnej organizacji", async () => {
    signIn({ organizationId: null });

    expect(await readFromModule()).toEqual({ ok: false, status: 403 });
  });

  it("zwraca 403, gdy zwykły użytkownik nie należy do organizacji", async () => {
    signIn({ memberRole: null });

    expect(await readFromModule()).toEqual({ ok: false, status: 403 });
  });
});

describe("createUpload autoryzacja", () => {
  it("zwraca 401 bez sesji, bez przekierowania i bez zapisu", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(401);
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("zwraca 403 bez aktywnej organizacji i nie zapisuje", async () => {
    signIn({ organizationId: null });

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });
});

describe("createUpload walidacja wejścia", () => {
  it("zwraca 400 bez pola file", async () => {
    const result = await createUpload(formWith({ purpose: "editor-image" }));

    expect(result.status).toBe(400);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("zwraca 400, gdy file jest tekstem, a nie plikiem", async () => {
    const result = await createUpload(
      formWith({ file: "to nie jest plik", purpose: "editor-image" }),
    );

    expect(result.status).toBe(400);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("zwraca 400 dla nieznanego celu", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "nieznany-cel" }),
    );

    expect(result.status).toBe(400);
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("zwraca 400 bez pola purpose", async () => {
    const result = await createUpload(formWith({ file: await makePng() }));

    expect(result.status).toBe(400);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("zwraca 400 dla pustego pliku", async () => {
    const result = await createUpload(
      formWith({ file: new Uint8Array(0), purpose: "editor-image" }),
    );

    expect(result.status).toBe(400);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("zwraca 415 dla typu spoza listy celu", async () => {
    const result = await createUpload(
      formWith(
        {
          file: new TextEncoder().encode("<html><script>1</script></html>"),
          purpose: "editor-image",
        },
        "x.html",
      ),
    );

    expect(result.status).toBe(415);
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("zwraca 413 dla pliku większego niż limit celu", async () => {
    const png = await makePng();
    const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
    oversized.set(png);

    const result = await createUpload(
      formWith({ file: oversized, purpose: "editor-image" }),
    );

    expect(result.status).toBe(413);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("zwraca 400 invalid_image dla uszkodzonego obrazu", async () => {
    const truncated = (await makePng(400, 400)).slice(0, 70);

    const result = await createUpload(
      formWith({ file: truncated, purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 400, body: { error: "invalid_image" } });
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });
});

describe("createUpload długość nazwy pliku", () => {
  it("przyjmuje nazwę pliku o długości 255 znaków i zapisuje ją bez zmian", async () => {
    const name = `${"n".repeat(251)}.png`;

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }, name),
    );

    expect(result.status).toBe(201);
    expect(mockUploadCreate.mock.calls[0]![0].data.fileName).toBe(name);
  });

  it("zwraca 400 invalid_input dla nazwy pliku o długości 256 znaków i nic nie zapisuje", async () => {
    const result = await createUpload(
      formWith(
        { file: await makePng(), purpose: "editor-image" },
        `${"n".repeat(252)}.png`,
      ),
    );

    expect(result).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("zwraca 400 invalid_input dla pustej nazwy pliku i nic nie zapisuje", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }, ""),
    );

    expect(result).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });
});

describe("createUpload zapis", () => {
  it("zapisuje PNG jako editor-image: 201, url, rekord organizacji A i obiekt", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(201);
    if (result.status !== 201) {
      return;
    }
    const { id } = result.body;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.body.url).toBe(`/api/uploads/${id}`);
    expect(result.body.fileName).toBe("photo.png");
    expect(result.body.mimeType).toBe("image/jpeg");
    expect(mockPutObject).toHaveBeenCalledTimes(1);
    const [scope, key, body, contentType] = mockPutObject.mock.calls[0]!;
    expect(scope).toEqual(ORG_SCOPE_A);
    expect(key).toBe(`orgs/org-a/editor-image/${id}.jpg`);
    expect(contentType).toBe("image/jpeg");
    expect((body as Uint8Array).length).toBe(result.body.size);
    expect(mockUploadCreate).toHaveBeenCalledTimes(1);
    expect(mockUploadCreate.mock.calls[0]![0].data).toEqual({
      id,
      organizationId: "org-a",
      uploadedById: "user-1",
      purpose: "editor-image",
      key: `orgs/org-a/editor-image/${id}.jpg`,
      fileName: "photo.png",
      mimeType: "image/jpeg",
      size: result.body.size,
      visibility: "PUBLIC",
    });
  });

  it("zapisuje audyt upload.created dla organizacji i użytkownika", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
    expect(mockTrackAudit.mock.calls[0]![0]).toMatchObject({
      action: "upload.created",
      organizationId: "org-a",
      actorUserId: "user-1",
      entityId: result.status === 201 ? result.body.id : "brak",
    });
  });

  it("pozwala wgrać plik zwykłemu członkowi", async () => {
    signIn({ memberRole: "member" });

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(201);
  });

  it("ignoruje organizationId z formularza", async () => {
    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        organizationId: "org-b",
      }),
    );

    expect(result.status).toBe(201);
    expect(mockUploadCreate.mock.calls[0]![0].data.organizationId).toBe(
      "org-a",
    );
    expect(mockPutObject.mock.calls[0]![1]).toMatch(/^orgs\/org-a\//);
  });

  it("ustawia widoczność ORGANIZATION i zachowuje png dla celu organizacyjnego bez resize", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "private-scan" }),
    );

    expect(result.status).toBe(201);
    const data = mockUploadCreate.mock.calls[0]![0].data;
    expect(data.visibility).toBe("ORGANIZATION");
    expect(data.mimeType).toBe("image/png");
    expect(data.key).toMatch(/^orgs\/org-a\/private-scan\/[0-9a-f-]{36}\.png$/);
  });
});

describe("createUpload tryb serwisowy", () => {
  const asSuperadmin = () =>
    signIn({ userRole: "superadmin", memberRole: null });
  const confirmation = (organizationId: string) =>
    JSON.stringify({ serviceModeConfirmed: true, organizationId });

  it("returns 403 with the service mode confirmation code and writes nothing without a confirmation", async () => {
    intlState.failTranslations = true;
    asSuperadmin();

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({
      status: 403,
      body: { error: "core.service-mode-confirmation-required" },
    });
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("zapisuje z potwierdzeniem aktywnej organizacji", async () => {
    asSuperadmin();

    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        serviceModeConfirmation: confirmation("org-a"),
      }),
    );

    expect(result.status).toBe(201);
    expect(mockUploadCreate.mock.calls[0]![0].data.organizationId).toBe(
      "org-a",
    );
  });

  it("zwraca 403 przy potwierdzeniu innej organizacji", async () => {
    asSuperadmin();

    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        serviceModeConfirmation: confirmation("org-b"),
      }),
    );

    expect(result.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("zwraca 403, gdy członek podaje potwierdzenie nieaktualnej organizacji", async () => {
    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        serviceModeConfirmation: confirmation("org-b"),
      }),
    );

    expect(result.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
  });
});

describe("createUpload awarie zależności", () => {
  it("usuwa obiekt z tym samym kluczem i zwraca 500, gdy zapis rekordu pada", async () => {
    mockUploadCreate.mockRejectedValue(new Error("db down"));

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(500);
    expect(typeof (result.body as { error: string }).error).toBe("string");
    expect(mockPutObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject.mock.calls[0]![0]).toEqual(ORG_SCOPE_A);
    expect(mockDeleteObject.mock.calls[0]![1]).toBe(
      mockPutObject.mock.calls[0]![1],
    );
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("zwraca 500 i loguje upload rollback failed z błędem sprzątania i kluczem, gdy padają zapis rekordu i usunięcie obiektu", async () => {
    const cleanupError = new Error("s3 delete down");
    mockUploadCreate.mockRejectedValue(new Error("db down"));
    mockDeleteObject.mockRejectedValue(cleanupError);

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
    const key = mockPutObject.mock.calls[0]![1] as string;
    const uploadId = uploadIdFromKey(key);
    expect(mockLoggerError).toHaveBeenCalledWith("upload rollback failed", {
      organizationId: "org-a",
      uploadId,
      err: cleanupError,
      key,
    });
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("zwraca 500 bez rekordu, gdy zapis obiektu pada", async () => {
    mockPutObject.mockRejectedValue(new Error("s3 down"));

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(500);
    expect(mockUploadCreate).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });
});

describe("createUpload failure logging", () => {
  it("logs a failed putObject with the storage error", async () => {
    const storageError = new Error("s3 down");
    mockPutObject.mockRejectedValue(storageError);

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
    expect(mockLoggerError).toHaveBeenCalledWith("upload putObject failed", {
      organizationId: "org-a",
      uploadId: uploadIdFromKey(mockPutObject.mock.calls[0]![1] as string),
      err: storageError,
    });
  });

  it("logs a failed record create with the database error", async () => {
    const databaseError = new Error("db down");
    mockUploadCreate.mockRejectedValue(databaseError);

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
    expect(mockLoggerError).toHaveBeenCalledWith(
      "upload record create failed",
      {
        organizationId: "org-a",
        uploadId: uploadIdFromKey(mockPutObject.mock.calls[0]![1] as string),
        err: databaseError,
      },
    );
  });
});

describe("createUpload kody błędów i audyt", () => {
  it("zwraca dokładny kod unauthorized dla braku sesji", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 401, body: { error: "unauthorized" } });
  });

  it("zwraca dokładny kod invalid_input bez pliku", async () => {
    const result = await createUpload(formWith({ purpose: "editor-image" }));

    expect(result).toEqual({ status: 400, body: { error: "invalid_input" } });
  });

  it("zwraca dokładny kod unknown_purpose dla nieznanego celu", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "nieznany-cel" }),
    );

    expect(result).toEqual({ status: 400, body: { error: "unknown_purpose" } });
  });

  it("zwraca dokładny kod storage_failed, gdy zapis obiektu pada", async () => {
    mockPutObject.mockRejectedValue(new Error("s3 down"));

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
  });

  it("zwraca dokładny kod storage_failed, gdy zapis rekordu pada", async () => {
    mockUploadCreate.mockRejectedValue(new Error("db down"));

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
  });

  it("zapisuje audyt z entityType upload i newData z celem, kluczem i rozmiarem", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result.status).toBe(201);
    if (result.status !== 201) {
      return;
    }
    expect(mockTrackAudit.mock.calls[0]![0]).toEqual({
      organizationId: "org-a",
      actorUserId: "user-1",
      serviceMode: false,
      impersonatedBy: null,
      action: "upload.created",
      entityType: "upload",
      entityId: result.body.id,
      newData: {
        purpose: "editor-image",
        key: `orgs/org-a/editor-image/${result.body.id}.jpg`,
        size: result.body.size,
      },
    });
  });
});

describe("createUpload potwierdzenie i awarie przygotowania", () => {
  it("zwraca 403 i nic nie zapisuje przy niepoprawnym JSON w serviceModeConfirmation w trybie serwisowym", async () => {
    signIn({ userRole: "superadmin", memberRole: null });

    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        serviceModeConfirmation: "{nie-json",
      }),
    );

    expect(result.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("zwraca 403 przy niepoprawnym JSON w serviceModeConfirmation także dla członka", async () => {
    const result = await createUpload(
      formWith({
        file: await makePng(),
        purpose: "editor-image",
        serviceModeConfirmation: "{nie-json",
      }),
    );

    expect(result.status).toBe(403);
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("answers 500 resize_unavailable where images cannot be resized, and stores nothing", async () => {
    const { ResizeUnavailableError } =
      await import("../../prepare-upload-body");
    const failure = new ResizeUnavailableError();
    prepareFailure.value = failure;

    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(result).toEqual({
      status: 500,
      body: { error: "resize_unavailable" },
    });
    expect(mockLoggerError).toHaveBeenLastCalledWith(
      "upload image cannot be resized",
      { organizationId: "org-a", purpose: "editor-image", err: failure },
    );
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("rzuca dalej błąd przygotowania inny niż InvalidImageError i nic nie zapisuje", async () => {
    prepareFailure.value = new Error("sharp boom");

    await expect(
      createUpload(
        formWith({ file: await makePng(), purpose: "editor-image" }),
      ),
    ).rejects.toThrow("sharp boom");
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });
});

describe("createUpload on the scoped storage api", () => {
  const ORG_24 = "aaaaaaaaaaaaaaaaaaaaaaaa";

  it("writes one object under the organization purpose namespace and stores the same key on the record", async () => {
    signIn({ organizationId: ORG_24 });

    const result = await createUpload(
      formWith({ file: await makePng(1, 1), purpose: "editor-image" }),
    );

    expect(result.status).toBe(201);
    expect(mockPutObject).toHaveBeenCalledTimes(1);
    const [scope, key] = mockPutObject.mock.calls[0]!;
    expect(scope).toEqual({ kind: "organization", organizationId: ORG_24 });
    expect(key).toMatch(
      /^orgs\/aaaaaaaaaaaaaaaaaaaaaaaa\/editor-image\/[0-9a-f-]{36}\.[a-z]+$/,
    );
    expect(mockUploadCreate.mock.calls[0]![0].data.key).toBe(key);
  });

  it("deletes through the same organization scope and key when the record write fails", async () => {
    signIn({ organizationId: ORG_24 });
    mockUploadCreate.mockRejectedValue(new Error("db down"));

    await createUpload(
      formWith({ file: await makePng(1, 1), purpose: "editor-image" }),
    );

    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject.mock.calls[0]![0]).toEqual({
      kind: "organization",
      organizationId: ORG_24,
    });
    expect(mockDeleteObject.mock.calls[0]![1]).toBe(
      mockPutObject.mock.calls[0]![1],
    );
  });

  it("returns the unknown_purpose code for a purpose key that is not a valid storage namespace and writes nothing", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "profile_image" }),
    );

    expect(result).toEqual({ status: 400, body: { error: "unknown_purpose" } });
    expect(mockPutObject).not.toHaveBeenCalled();
    expect(mockUploadCreate).not.toHaveBeenCalled();
  });

  it("still accepts a valid purpose while a nonconforming one is registered", async () => {
    const result = await createUpload(
      formWith({ file: await makePng(), purpose: "private-scan" }),
    );

    expect(result.status).toBe(201);
  });
});

describe("createUpload ids", () => {
  it("gives the upload a UUIDv7 id carrying the current millisecond", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1797328800000 });
    try {
      const result = await createUpload(
        formWith({ file: await makePng(), purpose: "editor-image" }),
      );

      expect(result.status).toBe(201);
      if (result.status !== 201) {
        return;
      }
      expect(result.body.id).toMatch(UUID_V7);
      expect(result.body.id.startsWith("01a27925-0900-7")).toBe(true);
      expect(mockUploadCreate.mock.calls[0]![0].data.key).toBe(
        `orgs/org-a/editor-image/${result.body.id}.jpg`,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives two uploads different UUIDv7 ids", async () => {
    const first = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );
    const second = await createUpload(
      formWith({ file: await makePng(), purpose: "editor-image" }),
    );

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    if (first.status !== 201 || second.status !== 201) {
      return;
    }
    expect(first.body.id).toMatch(UUID_V7);
    expect(second.body.id).toMatch(UUID_V7);
    expect(first.body.id).not.toBe(second.body.id);
  });
});
