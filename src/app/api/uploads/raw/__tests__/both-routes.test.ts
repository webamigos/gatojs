// @vitest-environment node
import { createHash } from "node:crypto";
import sharp from "sharp";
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
import { POST as postMultipart } from "../../route";
import { POST as postRaw } from "../route";
import {
  excelFile,
  wordFile,
  wordFileWithTheTypesAtTheEnd,
} from "./office-files";
import {
  bytesOf,
  HTML,
  multipartRequest,
  PDF,
  rawRequest,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

interface SentFile {
  file: Uint8Array;
  fileName: string;
  purpose: string;
}

type Send = (sent: SentFile) => Promise<Response>;

const routes: [string, Send][] = [
  ["multipart", (sent) => postMultipart(multipartRequest(sent))],
  [
    "raw",
    ({ file, fileName, purpose }) =>
      postRaw(
        rawRequest({
          body: file,
          query: `?purpose=${purpose}`,
          headers: { "x-file-name": encodeURIComponent(fileName) },
        }),
      ),
  ],
];

const CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
const UTF8_MARK = Uint8Array.of(0xef, 0xbb, 0xbf);
const ID =
  "[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const WORD_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const EXCEL_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

beforeEach(() => {
  world.open(useInMemoryStorage());
});

afterEach(() => {
  world.close();
});

function withZeroByteAt(index: number): Uint8Array {
  const content = new Uint8Array(6000).fill(32);
  content.set(bytesOf("BEGIN:VCALENDAR\r\n"));
  content[index] = 0;
  return content;
}

function joined(...parts: Uint8Array[]): Uint8Array {
  return new Uint8Array(Buffer.concat(parts));
}

async function storedObject() {
  const stored = await world.storage().get(world.rows[0]!.key as string);
  return stored!;
}

const digestOf = (content: Uint8Array) =>
  createHash("sha256").update(content).digest("hex");

describe.each(routes)("text formats on the %s route", (_, send) => {
  const accepted: [string, SentFile, string][] = [
    [
      "a file that starts with the characters of the format",
      { file: bytesOf(CALENDAR), fileName: "plan.ics", purpose: "calendar" },
      "text/calendar",
    ],
    [
      "an extension in capital letters",
      { file: bytesOf(CALENDAR), fileName: "PLAN.ICS", purpose: "calendar" },
      "text/calendar",
    ],
    [
      "a byte order mark before the first characters",
      {
        file: joined(UTF8_MARK, bytesOf(CALENDAR)),
        fileName: "plan.ics",
        purpose: "calendar",
      },
      "text/calendar",
    ],
    [
      "a zero byte right after the first 4096 bytes",
      {
        file: withZeroByteAt(4096),
        fileName: "plan.ics",
        purpose: "calendar",
      },
      "text/calendar",
    ],
    [
      "a format without first characters by its extension",
      { file: bytesOf("a;b\n1;2\n"), fileName: "t.csv", purpose: "table" },
      "text/csv",
    ],
    [
      "a PDF named .ics when the purpose also accepts PDF, as a PDF",
      { file: PDF, fileName: "plan.ics", purpose: "calendar-or-pdf" },
      "application/pdf",
    ],
    [
      "the text format of a purpose that also accepts PDF",
      {
        file: bytesOf(CALENDAR),
        fileName: "plan.ics",
        purpose: "calendar-or-pdf",
      },
      "text/calendar",
    ],
  ];

  it.each(accepted)("accepts %s", async (_case, sent, mimeType) => {
    const response = await send(sent);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      mimeType,
      fileName: sent.fileName,
      size: sent.file.byteLength,
    });
    expect(world.rows).toEqual([expect.objectContaining({ mimeType })]);
    const stored = await storedObject();
    expect(stored.contentType).toBe(mimeType);
    expect(digestOf(stored.body)).toBe(digestOf(sent.file));
  });

  it.each([
    ["plan.ics", "calendar", bytesOf(CALENDAR), "calendar", "ics"],
    ["PLAN.ICS", "calendar", bytesOf(CALENDAR), "calendar", "ics"],
    ["plan.ics", "calendar-or-pdf", PDF, "calendar-or-pdf", "pdf"],
  ])(
    "gives the key of %s in %s the extension of the recognized format",
    async (fileName, purpose, file, namespace, extension) => {
      await send({ file, fileName, purpose });

      expect(world.rows[0]!.key).toMatch(
        new RegExp(`^orgs/org-a/${namespace}/${ID}\\.${extension}$`),
      );
    },
  );

  const calendar = (file: Uint8Array, fileName = "plan.ics"): SentFile => ({
    file,
    fileName,
    purpose: "calendar",
  });

  const refused: [string, SentFile][] = [
    ["an HTML page", calendar(HTML, "page.html")],
    ["an HTML page named .ics", calendar(HTML)],
    [
      "an SVG image named .ics",
      calendar(bytesOf('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
    ],
    ["a zero byte as byte 4096", calendar(withZeroByteAt(4095))],
    ["a zero byte right after the characters", calendar(withZeroByteAt(17))],
    [
      "a zero byte in a format without first characters",
      { file: bytesOf("a;b\n1;\0"), fileName: "t.csv", purpose: "table" },
    ],
    [
      "the right content with another extension",
      calendar(bytesOf(CALENDAR), "plan.txt"),
    ],
    [
      "the extension in the middle of the name",
      calendar(bytesOf(CALENDAR), "plan.ics.txt"),
    ],
    [
      "the letters of the extension without a dot",
      calendar(bytesOf(CALENDAR), "planics"),
    ],
    ["the first characters after a space", calendar(bytesOf(` ${CALENDAR}`))],
    ["only a part of the first characters", calendar(bytesOf("BEGIN:VCAL"))],
    [
      "the first characters in small letters",
      calendar(bytesOf("begin:vcalendar\r\n")),
    ],
    ["a PDF named .ics", calendar(PDF)],
    [
      "a PDF named .csv in a format without first characters",
      { file: PDF, fileName: "t.csv", purpose: "table" },
    ],
    [
      "XML named .csv in a format without first characters",
      {
        file: bytesOf('<?xml version="1.0"?><a/>'),
        fileName: "t.csv",
        purpose: "table",
      },
    ],
    [
      "a text format in a purpose without text formats",
      { file: bytesOf(CALENDAR), fileName: "plan.ics", purpose: "scan" },
    ],
  ];

  it.each(refused)("refuses %s with 415", async (_case, sent) => {
    const response = await send(sent);

    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: "unsupported_type" });
    expect(world.traces()).toEqual(NO_TRACES);
  });
});

describe.each(routes)("a file name on the %s route", (_, send) => {
  it.each([
    ["a zero character", "report\u0000.pdf"],
    ["a tab", "report\u0009.pdf"],
    ["the last control character below a space", "report\u001f.pdf"],
    ["a delete character", "report\u007f.pdf"],
    ["a control character above ASCII", "report\u0085.pdf"],
  ])("is refused with 400 when it contains %s", async (_case, fileName) => {
    const response = await send({ file: PDF, fileName, purpose: "scan" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_input" });
    expect(world.traces()).toEqual(NO_TRACES);
  });
});

describe.each(routes)("office files on the %s route", (_, send) => {
  it.each([
    ["report.docx", "docx", WORD_TYPE, wordFile],
    ["types-last.docx", "docx", WORD_TYPE, wordFileWithTheTypesAtTheEnd],
    ["budget.xlsx", "xlsx", EXCEL_TYPE, excelFile],
  ])(
    "stores %s of more than 3 MB as %s, byte for byte",
    async (fileName, extension, mimeType, create) => {
      const file = create();

      const response = await send({ file, fileName, purpose: "office" });

      expect(file.byteLength).toBeGreaterThan(3_145_728);
      expect(response.status).toBe(201);
      expect(world.rows).toEqual([
        expect.objectContaining({
          mimeType,
          size: file.byteLength,
          key: expect.stringMatching(
            new RegExp(`^orgs/org-a/office/${ID}\\.${extension}$`),
          ),
        }),
      ]);
      const stored = await storedObject();
      expect(stored.contentType).toBe(mimeType);
      expect(digestOf(stored.body)).toBe(digestOf(file));
    },
  );
});

describe.each(routes)("what the %s route leaves behind", (_, send) => {
  it("is one row, one object, one event, one audit entry and the answer", async () => {
    const response = await send({
      file: PDF,
      fileName: "umowa ż.pdf",
      purpose: "scan",
    });

    expect(response.status).toBe(201);
    const id = world.rows[0]!.id as string;
    expect(id).toMatch(new RegExp(`^${ID}$`));
    expect(await response.json()).toEqual({
      id,
      url: `/api/uploads/${id}`,
      fileName: "umowa ż.pdf",
      mimeType: "application/pdf",
      size: 29,
    });
    expect(world.rows).toEqual([
      {
        id,
        organizationId: "org-a",
        uploadedById: "user-1",
        purpose: "scan",
        key: `orgs/org-a/scan/${id}.pdf`,
        fileName: "umowa ż.pdf",
        mimeType: "application/pdf",
        size: 29,
        visibility: "ORGANIZATION",
      },
    ]);
    expect(world.storage().keys()).toEqual([`orgs/org-a/scan/${id}.pdf`]);
    expect(world.auditEntries).toEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-1",
        serviceMode: false,
        impersonatedBy: null,
        action: "upload.created",
        entityType: "upload",
        entityId: id,
        newData: {
          purpose: "scan",
          key: `orgs/org-a/scan/${id}.pdf`,
          size: 29,
        },
      },
    ]);
    expect(world.announced).toHaveLength(1);
    expect(world.announced[0]).toMatchObject({
      name: "uploads.created",
      organizationId: "org-a",
      actorUserId: "user-1",
      serviceMode: false,
      impersonatedBy: null,
    });
    expect((world.announced[0] as { payload: unknown }).payload).toEqual({
      uploadId: id,
      purpose: "scan",
      mimeType: "application/pdf",
      size: 29,
    });
  });
});

describe("a purpose that resizes images", () => {
  async function widePng(): Promise<Uint8Array> {
    return new Uint8Array(
      await sharp({
        create: {
          width: 2000,
          height: 1000,
          channels: 3,
          background: "#0a78c8",
        },
      })
        .png()
        .toBuffer(),
    );
  }

  it.each(routes)(
    "stores a JPEG of 1200 by 600 through the %s route",
    async (_, send) => {
      const response = await send({
        file: await widePng(),
        fileName: "wide.png",
        purpose: "photo",
      });

      expect(response.status).toBe(201);
      const stored = await storedObject();
      const { format, width, height } = await sharp(stored.body).metadata();
      expect({ format, width, height }).toEqual({
        format: "jpeg",
        width: 1200,
        height: 600,
      });
      expect(stored.contentType).toBe("image/jpeg");
      const id = world.rows[0]!.id as string;
      expect(world.rows).toEqual([
        {
          id,
          organizationId: "org-a",
          uploadedById: "user-1",
          purpose: "photo",
          key: `orgs/org-a/photo/${id}.jpg`,
          fileName: "wide.png",
          mimeType: "image/jpeg",
          size: stored.body.byteLength,
          visibility: "PUBLIC",
        },
      ]);
      expect(await response.json()).toEqual({
        id,
        url: `/api/uploads/${id}`,
        fileName: "wide.png",
        mimeType: "image/jpeg",
        size: stored.body.byteLength,
      });
    },
  );

  it("stores the same bytes through both routes", async () => {
    const file = await widePng();
    const digests: string[] = [];
    for (const [, send] of routes) {
      world.rows.length = 0;
      await send({ file, fileName: "wide.png", purpose: "photo" });
      digests.push(digestOf((await storedObject()).body));
    }

    expect(digests[1]).toBe(digests[0]);
  });

  it.each(routes)(
    "answers 400 invalid_image for a damaged image on the %s route",
    async (_, send) => {
      const response = await send({
        file: (await widePng()).slice(0, 70),
        fileName: "wide.png",
        purpose: "photo",
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_image" });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(routes)(
    "leaves a file that is not an image unchanged on the %s route",
    async (_, send) => {
      const response = await send({
        file: PDF,
        fileName: "report.pdf",
        purpose: "photo",
      });

      expect(response.status).toBe(201);
      expect(digestOf((await storedObject()).body)).toBe(digestOf(PDF));
      expect(world.rows[0]).toMatchObject({
        mimeType: "application/pdf",
        size: 29,
      });
    },
  );
});
