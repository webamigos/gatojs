// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { world } = await vi.hoisted(async () => ({
  world: (await import("./upload-world")).createUploadWorld(),
}));

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(world.intl);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: () => world.readSession() } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: world.prisma }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    world.auditEntries.push(entry);
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: world.logger }));
vi.mock("@/modules.data.generated", async () => {
  const { withReportFile } =
    await import("@/features/uploads/services/__tests__/server-only-purpose.fixture");
  const { uploadModules } = await import("./upload-world");
  return withReportFile({ modules: uploadModules as ModuleDef[] });
});
vi.mock("@/server-registry.generated", () => world.serverRegistry());

import { useInMemoryStorage as installStorage } from "@/features/storage/testing";
import { saveUpload } from "@/features/uploads/services/save-upload";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { POST as postForm } from "../../route";
import { POST as postRaw } from "../route";
import {
  CONFIRMATION_OF_ORG_A,
  HTML,
  PDF,
  rawRequest,
  trackedBody,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

const TEN_GIGABYTES = "10737418240";
const EMPTY = new Uint8Array();
const UNKNOWN_PURPOSE = { status: 400, body: { error: "unknown_purpose" } };

const REFUSED_PURPOSES = [
  ["of the server", "report-file"],
  ["that does not exist", "no-such-purpose"],
] as const;

async function sendForm(
  purpose: string,
  file: Uint8Array = PDF,
  { confirmation, length }: { confirmation?: string; length?: string } = {},
) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(file)], "report.pdf"));
  form.set("purpose", purpose);
  if (confirmation !== undefined) {
    form.set("serviceModeConfirmation", confirmation);
  }
  const response = await postForm(
    new Request("http://localhost/api/uploads", {
      method: "POST",
      body: form,
      headers: { "content-length": length ?? String(file.byteLength + 1000) },
    }),
  );
  return { status: response.status, body: (await response.json()) as unknown };
}

async function sendRaw(
  purpose: string,
  file: Uint8Array = PDF,
  headers: Record<string, string> = {},
) {
  const body = trackedBody([file]);
  const response = await postRaw(
    rawRequest({
      body: body.stream,
      query: `?purpose=${purpose}`,
      headers: { "content-length": String(file.byteLength), ...headers },
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as unknown,
    bytesRead: body.seen.bytes,
  };
}

beforeEach(() => {
  world.open(installStorage());
});

afterEach(() => {
  world.close();
});

describe.each(REFUSED_PURPOSES)(
  "a form with a purpose %s",
  (_name, purpose) => {
    it.each([
      ["a good file", PDF],
      ["an empty file", EMPTY],
      ["a file of a wrong type", HTML],
    ])("is refused as unknown with %s, and leaves nothing", async (_, file) => {
      expect(await sendForm(purpose, file)).toEqual(UNKNOWN_PURPOSE);
      expect(world.traces()).toEqual(NO_TRACES);
      expect(world.loggedErrors).toEqual([]);
    });

    it("is refused as unknown for a superadmin who confirmed service mode", async () => {
      world.signInAsServiceAccount();

      expect(
        await sendForm(purpose, PDF, { confirmation: CONFIRMATION_OF_ORG_A }),
      ).toEqual(UNKNOWN_PURPOSE);
      expect(world.traces()).toEqual(NO_TRACES);
    });

    it("is too large above the limit of the purposes of a browser", async () => {
      expect(await sendForm(purpose, PDF, { length: "9000000" })).toEqual({
        status: 413,
        body: { error: "too_large" },
      });
      expect(world.traces()).toEqual(NO_TRACES);
    });

    it("is refused without a session before the purpose matters", async () => {
      world.signOut();

      expect(await sendForm(purpose)).toEqual({
        status: 401,
        body: { error: "unauthorized" },
      });
      expect(world.traces()).toEqual(NO_TRACES);
    });
  },
);

describe.each(REFUSED_PURPOSES)(
  "a raw upload with a purpose %s",
  (_name, purpose) => {
    it.each([
      ["a good file", PDF, {}],
      ["a file of a wrong type", HTML, {}],
      ["a declared length of 0", PDF, { "content-length": "0" }],
      ["a declared length of 10 GB", PDF, { "content-length": TEN_GIGABYTES }],
    ])(
      "is refused as unknown with %s, before the body is read",
      async (_, file, headers) => {
        expect(await sendRaw(purpose, file, headers)).toEqual({
          ...UNKNOWN_PURPOSE,
          bytesRead: 0,
        });
        expect(world.traces()).toEqual(NO_TRACES);
        expect(world.loggedErrors).toEqual([]);
      },
    );

    it("is refused as unknown for a superadmin who confirmed service mode", async () => {
      world.signInAsServiceAccount();

      expect(
        await sendRaw(purpose, PDF, {
          "x-service-mode-confirmation": CONFIRMATION_OF_ORG_A,
        }),
      ).toEqual({ ...UNKNOWN_PURPOSE, bytesRead: 0 });
      expect(world.traces()).toEqual(NO_TRACES);
    });

    it("is refused without a session before the purpose matters", async () => {
      world.signOut();

      expect(await sendRaw(purpose)).toEqual({
        status: 401,
        body: { error: "unauthorized" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    });
  },
);

describe("next to the refused purposes", () => {
  it.each([
    ["the form route", () => sendForm("scan")],
    ["the raw route", () => sendRaw("scan")],
  ])("%s still accepts a file of the organization", async (_name, sendScan) => {
    expect(await sendScan()).toMatchObject({
      status: 201,
      body: { fileName: "report.pdf", size: 29 },
    });
    expect(world.rows).toMatchObject([
      { purpose: "scan", visibility: "ORGANIZATION" },
    ]);
    expect(world.storage().keys()).toHaveLength(1);
  });

  it.each([
    ["report-file", "SERVER"],
    ["scan", "ORGANIZATION"],
  ])(
    "code on the server saves a file of %s as %s",
    async (purpose, visibility) => {
      const saved = await runInRequestOrganization(
        { organizationId: "org-a" },
        () =>
          saveUpload(
            {
              userId: "user-1",
              organizationId: "org-a",
              orgRole: "member",
              memberRole: "member",
              userRole: "user",
              serviceMode: false,
              impersonatedBy: null,
              timezone: "UTC",
            },
            { purpose, fileName: "report.pdf", content: PDF },
          ),
      );

      expect(saved.ok).toBe(true);
      expect(world.rows).toMatchObject([{ purpose, visibility }]);
      expect(world.storage().keys()).toHaveLength(1);
    },
  );
});
