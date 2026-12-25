// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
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
  auth: { api: { getSession: async () => world.session.value } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: world.prisma }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    world.auditEntries.push(entry);
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: world.logger }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./upload-world")).uploadModules,
}));
vi.mock("@/server-registry.generated", () => world.serverRegistry());

import { useInMemoryStorage } from "@/features/storage/testing";
import { POST, runtime } from "../route";
import {
  bytesOf,
  CONFIRMATION_OF_ORG_A,
  CONFIRMATION_OF_ORG_B,
  HTML,
  PDF,
  rawRequest,
  trackedBody,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

const TEN_GIGABYTES = "10737418240";

beforeEach(() => {
  world.open(useInMemoryStorage());
});

afterEach(() => {
  world.close();
});

async function refusalOf(
  headers: Record<string, string | null>,
  query?: string,
) {
  const body = trackedBody([HTML]);
  const response = await POST(
    rawRequest({ body: body.stream, headers, query }),
  );
  return {
    status: response.status,
    body: (await response.json()) as unknown,
    bytesRead: body.seen.bytes,
  };
}

async function upload(
  headers: Record<string, string | null> = {},
  query?: string,
) {
  const response = await POST(rawRequest({ body: PDF, headers, query }));
  return { status: response.status, body: (await response.json()) as unknown };
}

describe("POST /api/uploads/raw", () => {
  it("runs on the Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
  });

  it("stores the body as the file and answers 201", async () => {
    const response = await POST(rawRequest({ body: PDF }));

    expect(response.status).toBe(201);
    expect(world.rows).toHaveLength(1);
    expect(world.storage().keys()).toEqual([world.rows[0]!.key]);
    const stored = await world.storage().get(world.rows[0]!.key as string);
    expect(new TextDecoder().decode(stored!.body)).toBe(
      "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n",
    );
    expect(stored!.contentType).toBe("application/pdf");
  });
});

describe("the order of the refusals of the raw route", () => {
  const EVERYTHING_WRONG = {
    "content-type": "text/plain",
    "x-file-name": null,
  };
  const UNKNOWN = "?purpose=no-such-purpose";

  it("answers 411 without a Content-Length before it looks at the session", async () => {
    world.signOut();

    expect(await refusalOf(EVERYTHING_WRONG, UNKNOWN)).toEqual({
      status: 411,
      body: { error: "length_required" },
      bytesRead: 0,
    });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each(["", "abc", "-1", "1.5", "1e3", "0x10", "10, 10", "NaN", "Infinity"])(
    "answers 411 for the invalid Content-Length %j",
    async (length) => {
      expect(await refusalOf({ "content-length": length })).toEqual({
        status: 411,
        body: { error: "length_required" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it("answers 401 without a session before it looks at the size and the headers", async () => {
    world.signOut();

    expect(
      await refusalOf(
        { ...EVERYTHING_WRONG, "content-length": TEN_GIGABYTES },
        UNKNOWN,
      ),
    ).toEqual({ status: 401, body: { error: "unauthorized" }, bytesRead: 0 });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    ["no active organization", { organizationId: null }],
    ["no membership in the active organization", { memberRole: null }],
  ])("answers 403 with %s before it looks at the headers", async (_, who) => {
    world.signIn(who);

    expect(
      await refusalOf(
        { ...EVERYTHING_WRONG, "content-length": TEN_GIGABYTES },
        UNKNOWN,
      ),
    ).toEqual({ status: 403, body: { error: "unauthorized" }, bytesRead: 0 });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("answers 403 without the confirmation in service mode before it looks at the headers", async () => {
    world.signInAsServiceAccount();

    expect(
      await refusalOf(
        { ...EVERYTHING_WRONG, "content-length": TEN_GIGABYTES },
        UNKNOWN,
      ),
    ).toEqual({
      status: 403,
      body: { error: "Confirm the change in service mode" },
      bytesRead: 0,
    });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    null,
    "text/plain",
    "application/pdf",
    "multipart/form-data; boundary=x",
    "application/x-www-form-urlencoded",
    "text/plain; x=application/octet-stream",
    "application/octet-stream-x",
  ])(
    "answers 400 invalid_input for the Content-Type %j before it looks at the purpose and the size",
    async (contentType) => {
      expect(
        await refusalOf(
          { "content-type": contentType, "content-length": TEN_GIGABYTES },
          UNKNOWN,
        ),
      ).toEqual({
        status: 400,
        body: { error: "invalid_input" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each([
    ["is missing", null],
    ["is empty", ""],
    ["is not percent-encoded correctly", "%E0%A4%A"],
    ["ends in the middle of an escape", "report%"],
    ["has 256 characters after decoding", "%C5%BC".repeat(256)],
    ["contains a zero character", "report%00.pdf"],
    ["contains a tab", "report%09.pdf"],
    ["contains a line feed", "report%0A.pdf"],
    ["contains a carriage return", "report%0D.pdf"],
    ["starts with a control character", "%01report.pdf"],
    ["ends with the last control character below a space", "report.pdf%1F"],
    ["contains a delete character", "report%7F.pdf"],
    ["contains the first control character above ASCII", "report%C2%80.pdf"],
    ["contains the last control character above ASCII", "report%C2%9F.pdf"],
  ])(
    "answers 400 invalid_input when x-file-name %s, before it looks at the purpose and the size",
    async (_, fileName) => {
      expect(
        await refusalOf(
          { "x-file-name": fileName, "content-length": TEN_GIGABYTES },
          UNKNOWN,
        ),
      ).toEqual({
        status: 400,
        body: { error: "invalid_input" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(["0", TEN_GIGABYTES])(
    "answers 400 unknown_purpose before it looks at the Content-Length %s",
    async (length) => {
      expect(await refusalOf({ "content-length": length }, UNKNOWN)).toEqual({
        status: 400,
        body: { error: "unknown_purpose" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each([
    ["without a query", ""],
    ["with a query that has no purpose", "?fileName=report.pdf"],
  ])("answers 400 invalid_input %s", async (_, query) => {
    expect(await refusalOf({ "content-length": "10" }, query)).toEqual({
      status: 400,
      body: { error: "invalid_input" },
      bytesRead: 0,
    });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("does not take the purpose from a header or the name from the query", async () => {
    const refusal = await refusalOf(
      {
        "content-length": "10",
        "x-file-name": null,
        "x-purpose": "scan",
      },
      "?purpose=scan&fileName=report.pdf&name=report.pdf&x-file-name=report.pdf",
    );

    expect(refusal).toEqual({
      status: 400,
      body: { error: "invalid_input" },
      bytesRead: 0,
    });
  });

  it("answers 400 empty for a Content-Length of 0", async () => {
    expect(await refusalOf({ "content-length": "0" })).toEqual({
      status: 400,
      body: { error: "empty" },
      bytesRead: 0,
    });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    ["a purpose that streams", "?purpose=tiny", "11"],
    ["a purpose that resizes images", "?purpose=photo", "1048577"],
  ])(
    "answers 413 one byte above the limit of %s, before it looks at the type",
    async (_, query, length) => {
      expect(await refusalOf({ "content-length": length }, query)).toEqual({
        status: 413,
        body: { error: "too_large" },
        bytesRead: 0,
      });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it("accepts a file of exactly the limit of its purpose", async () => {
    const response = await POST(
      rawRequest({
        body: bytesOf("a;b\n1;2\n3;"),
        query: "?purpose=tiny",
        headers: { "x-file-name": "table.csv" },
      }),
    );

    expect(response.status).toBe(201);
    expect(world.rows[0]).toMatchObject({ size: 10 });
  });

  it("answers 415 for a type outside the purpose and stores nothing", async () => {
    const response = await POST(rawRequest({ body: HTML }));

    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: "unsupported_type" });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("refuses a wrong type after at most the first 1048576 bytes and the chunk that crosses them", async () => {
    let sendTheRest: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      sendTheRest = resolve;
    });
    const body = trackedBody([
      ...Array.from({ length: 17 }, () => new Uint8Array(65_536).fill(97)),
      async () => {
        await released;
        return new Uint8Array(3_080_192).fill(97);
      },
    ]);

    const response = await POST(
      rawRequest({
        body: body.stream,
        headers: { "content-length": "4194304" },
      }),
    );

    expect(response.status).toBe(415);
    expect(body.seen.bytes).toBeLessThanOrEqual(1_114_112);
    expect(world.traces()).toEqual(NO_TRACES);
    sendTheRest();
  });
});

describe("the file name of the raw route", () => {
  const storedName = () => world.rows[0]!.fileName;

  it("decodes the name once", async () => {
    await upload({ "x-file-name": "100%2525%20%C5%BC+a%2Fb.pdf" });

    expect(storedName()).toBe("100%25 ż+a/b.pdf");
  });

  it.each([
    ["a space", "%20report%20.pdf", " report .pdf"],
    ["the last character before delete", "report%7E.pdf", "report~.pdf"],
    ["a space that does not break", "report%C2%A0.pdf", "report\u00a0.pdf"],
  ])("accepts %s, next to the control characters", async (_, sent, name) => {
    const { status } = await upload({ "x-file-name": sent });

    expect(status).toBe(201);
    expect(storedName()).toBe(name);
  });

  it("accepts 255 characters that take three times as many bytes", async () => {
    const result = await upload({
      "x-file-name": `${"%E2%82%AC".repeat(251)}.pdf`,
    });

    expect(result).toMatchObject({ status: 201 });
    expect(storedName()).toBe(`${"€".repeat(251)}.pdf`);
  });

  test.prop(
    [
      fc
        .string({ unit: "grapheme", minLength: 1, maxLength: 60 })
        .filter((name) => name.length <= 255 && !name.includes("\0")),
    ],
    { numRuns: 40 },
  )("keeps every name as it was before encoding", async (name) => {
    world.rows.length = 0;

    const { status } = await upload({
      "x-file-name": encodeURIComponent(name),
    });

    expect(status).toBe(201);
    expect(storedName()).toBe(name);
  });
});

describe("the organization and service mode on the raw route", () => {
  it("lets a member upload into the active organization only", async () => {
    await upload(
      { "x-organization-id": "org-b" },
      "?purpose=scan&organizationId=org-b",
    );

    expect(world.rows[0]).toMatchObject({
      organizationId: "org-a",
      uploadedById: "user-1",
    });
    expect(world.rows[0]!.key).toMatch(
      /^orgs\/org-a\/scan\/[0-9a-f-]{36}\.pdf$/,
    );
  });

  it("stores in service mode with the confirmation of the active organization", async () => {
    world.signInAsServiceAccount();

    const result = await upload({
      "x-service-mode-confirmation": CONFIRMATION_OF_ORG_A,
    });

    expect(result).toMatchObject({ status: 201 });
    expect(world.rows[0]).toMatchObject({ organizationId: "org-a" });
    expect(world.auditEntries).toEqual([
      expect.objectContaining({ serviceMode: true, organizationId: "org-a" }),
    ]);
    expect(world.announced).toEqual([
      expect.objectContaining({ serviceMode: true, organizationId: "org-a" }),
    ]);
  });

  it.each([
    ["of another organization", CONFIRMATION_OF_ORG_B],
    ["that is not JSON", "{not-json"],
    ["that is empty", ""],
    ["that is only a flag", "true"],
    [
      "without the flag",
      '{"serviceModeConfirmed":false,"organizationId":"org-a"}',
    ],
  ])("answers 403 in service mode for a confirmation %s", async (_, value) => {
    world.signInAsServiceAccount();

    const refusal = await refusalOf({
      "content-length": "10",
      "x-service-mode-confirmation": value,
    });

    expect(refusal).toEqual({
      status: 403,
      body: { error: "Confirm the change in service mode" },
      bytesRead: 0,
    });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    ["of another organization", CONFIRMATION_OF_ORG_B],
    ["that is not JSON", "{not-json"],
  ])("answers 403 to a member with a confirmation %s", async (_, value) => {
    const refusal = await refusalOf({
      "content-length": "10",
      "x-service-mode-confirmation": value,
    });

    expect(refusal).toMatchObject({ status: 403, bytesRead: 0 });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("does not take the confirmation from the query", async () => {
    world.signInAsServiceAccount();

    const refusal = await refusalOf(
      { "content-length": "10" },
      `?purpose=scan&serviceModeConfirmation=${encodeURIComponent(CONFIRMATION_OF_ORG_A)}`,
    );

    expect(refusal).toMatchObject({ status: 403, bytesRead: 0 });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("stores two files with different ids when the same request arrives twice", async () => {
    await upload();
    await upload();

    expect(world.rows).toHaveLength(2);
    expect(world.rows[0]!.id).not.toBe(world.rows[1]!.id);
    expect(world.storage().keys()).toHaveLength(2);
  });
});
