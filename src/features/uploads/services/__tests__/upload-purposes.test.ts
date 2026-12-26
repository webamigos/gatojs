import { test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";

const { mockModules, mockLogger } = vi.hoisted(() => ({
  mockModules: [] as unknown[],
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/modules.data.generated", () => ({ modules: mockModules }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import {
  FORBIDDEN_MIME_TYPES,
  listUploadPurposes,
  maxUploadBytes,
  resolveUploadPurpose,
  validateUploadPurposes,
} from "../upload-purposes";
import * as uploadPurposesModule from "../upload-purposes";

const editorImage = {
  key: "editor-image",
  mimeTypes: ["image/jpeg", "image/png", "image/webp"],
  maxBytes: 5 * 1024 * 1024,
  visibility: "public",
  resizeImage: { maxWidth: 1200 },
};

function setModules(...purposes: unknown[][]) {
  mockModules.length = 0;
  purposes.forEach((uploadPurposes, index) => {
    mockModules.push({
      key: `m${index}`,
      nav: [],
      routePrefixes: [],
      uploadPurposes,
    });
  });
  mockModules.push({ key: "bez-celow", nav: [], routePrefixes: [] });
}

describe("FORBIDDEN_MIME_TYPES", () => {
  it.each([
    "image/svg+xml",
    "text/html",
    "application/xhtml+xml",
    "application/xml",
    "text/xml",
  ])("zawiera %s", (type) => {
    expect(FORBIDDEN_MIME_TYPES).toContain(type);
  });
});

describe("listUploadPurposes", () => {
  beforeEach(() => setModules([editorImage]));

  it("zwraca cele ze wszystkich modułów", () => {
    setModules(
      [editorImage],
      [
        {
          key: "avatar",
          mimeTypes: ["image/png"],
          maxBytes: 10,
          visibility: "organization",
        },
      ],
    );
    expect(listUploadPurposes().map((p) => p.key)).toEqual([
      "editor-image",
      "avatar",
    ]);
  });

  it.each([
    "image/svg+xml",
    "text/html",
    "application/xhtml+xml",
    "application/xml",
    "text/xml",
  ])("rzuca z nazwą celu, gdy cel deklaruje %s", (type) => {
    setModules([
      {
        key: "zly-cel",
        mimeTypes: ["image/png", type],
        maxBytes: 10,
        visibility: "public",
      },
    ]);
    expect(() => listUploadPurposes()).toThrow(/zly-cel/);
  });

  describe.each([
    "image/svg+xml",
    "text/html",
    "application/xhtml+xml",
    "application/xml",
    "text/xml",
    "text/javascript",
    "application/javascript",
    "text/css",
  ])("the forbidden type %s", (type) => {
    const message = `Upload purpose notes declares forbidden type ${type}`;
    const notes = {
      key: "notes",
      mimeTypes: ["image/png"],
      maxBytes: 10,
      visibility: "organization",
    };

    it("stops the app when it is in mimeTypes", () => {
      setModules([{ ...notes, mimeTypes: ["image/png", type] }]);

      expect(() => validateUploadPurposes()).toThrow(message);
      expect(() => listUploadPurposes()).toThrow(message);
    });

    it("stops the app when it is one of the textFormats", () => {
      setModules([
        {
          ...notes,
          textFormats: [
            { mimeType: "text/csv", extension: "csv" },
            { mimeType: type, extension: "txt", startsWith: "x" },
          ],
        },
      ]);

      expect(() => validateUploadPurposes()).toThrow(message);
      expect(() => listUploadPurposes()).toThrow(message);
    });
  });

  it.each(["Text/HTML", "text/html; charset=utf-8", "text/html;charset=utf-8"])(
    "stops the app when a text format hides a forbidden type as %s",
    (mimeType) => {
      setModules([
        {
          key: "notes",
          mimeTypes: [],
          textFormats: [{ mimeType, extension: "txt" }],
          maxBytes: 10,
          visibility: "organization",
        },
      ]);

      expect(() => validateUploadPurposes()).toThrow(
        /^Upload purpose notes declares forbidden type text\/html/i,
      );
    },
  );

  describe.each([
    "text/xsl",
    "TEXT/XSL",
    "text/xsl; charset=utf-8",
    "Text/CSS",
    "text/css;charset=utf-8",
    "text/css ; charset=utf-8",
    "Application/JavaScript",
    "application/x-javascript",
    "text/javascript1.5",
    "text/javascript; charset=utf-8",
    "application/ecmascript",
    "text/x-ecmascript",
    "text/ECMAScript",
    "text/jscript",
    "text/JScript; version=1",
    "text/livescript",
    "text/LiveScript",
    "application/rss+xml",
    "application/atom+xml; charset=utf-8",
    "Application/MathML+XML",
    "model/x3d+xml",
    "image/xml",
    "Application/XML;charset=utf-8",
  ])("the type %s that a browser can run", (mimeType) => {
    const refusal =
      /^Upload purpose notes declares forbidden type (text|application|image|model)\//i;
    const notes = { key: "notes", maxBytes: 10, visibility: "organization" };

    it("stops the app when it is in mimeTypes", () => {
      setModules([{ ...notes, mimeTypes: ["image/png", mimeType] }]);

      expect(() => validateUploadPurposes()).toThrow(refusal);
      expect(() => listUploadPurposes()).toThrow(refusal);
    });

    it("stops the app when it is one of the textFormats", () => {
      setModules([
        {
          ...notes,
          mimeTypes: [],
          textFormats: [{ mimeType, extension: "txt" }],
        },
      ]);

      expect(() => validateUploadPurposes()).toThrow(refusal);
      expect(() => listUploadPurposes()).toThrow(refusal);
    });
  });

  test.prop([
    fc.constantFrom("javascript", "ecmascript", "jscript", "livescript"),
    fc.stringMatching(/^[a-z0-9.-]{0,8}$/),
    fc.stringMatching(/^[a-z0-9.-]{0,8}$/),
    fc.constantFrom("mimeTypes", "textFormats"),
  ])(
    "stops the app for every type whose name contains the name of a script language",
    (script, before, after, list) => {
      const mimeType = `text/${before}${script}${after}`;
      setModules([
        {
          key: "notes",
          maxBytes: 10,
          visibility: "organization",
          mimeTypes: list === "mimeTypes" ? [mimeType] : [],
          textFormats:
            list === "textFormats" ? [{ mimeType, extension: "txt" }] : [],
        },
      ]);

      expect(() => validateUploadPurposes()).toThrow(
        /^Upload purpose notes declares forbidden type text\//,
      );
    },
  );

  it.each([
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/json",
    "application/postscript",
    "application/xml-dtd",
    "application/vnd.sample+xml-package",
    "text/plain; note=text/javascript",
  ])("accepts %s, which only looks like a forbidden type", (mimeType) => {
    setModules([
      {
        key: "notes",
        mimeTypes: [mimeType],
        textFormats: [{ mimeType, extension: "txt" }],
        maxBytes: 10,
        visibility: "organization",
      },
    ]);

    expect(() => validateUploadPurposes()).not.toThrow();
    expect(listUploadPurposes()).toHaveLength(1);
  });

  it("accepts text formats that are not forbidden and returns them with the purpose", () => {
    const calendar = {
      key: "calendar",
      mimeTypes: [],
      textFormats: [
        {
          mimeType: "text/calendar",
          extension: "ics",
          startsWith: "BEGIN:VCALENDAR",
        },
        { mimeType: "text/csv", extension: "csv" },
      ],
      maxBytes: 10,
      visibility: "organization",
    };
    setModules([calendar]);

    expect(() => validateUploadPurposes()).not.toThrow();
    expect(listUploadPurposes()).toEqual([calendar]);
  });

  it("rzuca z nazwą celu, gdy dwa moduły deklarują ten sam klucz", () => {
    setModules(
      [editorImage],
      [
        {
          key: "editor-image",
          mimeTypes: ["image/png"],
          maxBytes: 10,
          visibility: "public",
        },
      ],
    );
    expect(() => listUploadPurposes()).toThrow(/editor-image/);
  });
});

describe("resolveUploadPurpose", () => {
  beforeEach(() => setModules([editorImage]));

  it("zwraca definicję znanego celu", () => {
    expect(resolveUploadPurpose("editor-image")).toEqual(editorImage);
  });

  it("zwraca null dla nieznanego celu", () => {
    expect(resolveUploadPurpose("x")).toBeNull();
  });
});

describe("maxUploadBytes", () => {
  it("dla samego editor-image to 5242880", () => {
    setModules([editorImage]);
    expect(maxUploadBytes()).toBe(5242880);
  });

  it("zwraca największy limit, gdy największy jest w środku", () => {
    setModules(
      [
        {
          key: "a",
          mimeTypes: ["image/png"],
          maxBytes: 100,
          visibility: "public",
        },
      ],
      [
        {
          key: "b",
          mimeTypes: ["image/png"],
          maxBytes: 9000,
          visibility: "public",
        },
        {
          key: "c",
          mimeTypes: ["image/png"],
          maxBytes: 50,
          visibility: "public",
        },
      ],
    );
    expect(maxUploadBytes()).toBe(9000);
  });

  it("zwraca największy limit, gdy największy jest pierwszy", () => {
    setModules(
      [
        {
          key: "a",
          mimeTypes: ["image/png"],
          maxBytes: 9000,
          visibility: "public",
        },
      ],
      [
        {
          key: "b",
          mimeTypes: ["image/png"],
          maxBytes: 100,
          visibility: "public",
        },
      ],
    );
    expect(maxUploadBytes()).toBe(9000);
  });
});

describe("upload purpose registry validation", () => {
  const purpose = (key: string, maxBytes = 10) => ({
    key,
    mimeTypes: ["image/png"],
    maxBytes,
    visibility: "public",
  });

  beforeEach(() => {
    mockLogger.error.mockClear();
  });

  it("throws when a purpose key equals the key of an installed module", () => {
    mockModules.length = 0;
    mockModules.push({
      key: "exports",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [purpose("exports")],
    });

    expect(() => listUploadPurposes()).toThrow(
      "Upload purpose key exports collides with module key exports",
    );
    expect(() => validateUploadPurposes()).toThrow(
      "Upload purpose key exports collides with module key exports",
    );
  });

  it("detects a collision with the key of another module", () => {
    mockModules.length = 0;
    mockModules.push(
      { key: "exports", nav: [], routePrefixes: [] },
      {
        key: "reports",
        nav: [],
        routePrefixes: [],
        uploadPurposes: [purpose("exports")],
      },
    );

    expect(() => validateUploadPurposes()).toThrow(
      "Upload purpose key exports collides with module key exports",
    );
  });

  it("does not throw for the shipped editor-image purpose", () => {
    setModules([editorImage]);

    expect(() => validateUploadPurposes()).not.toThrow();
    expect(listUploadPurposes().map((entry) => entry.key)).toEqual([
      "editor-image",
    ]);
  });

  it("validateUploadPurposes throws for a key that is not a valid storage namespace", () => {
    setModules([purpose("profile_image")]);

    expect(() => validateUploadPurposes()).toThrow(
      "Upload purpose key profile_image is not a valid storage namespace",
    );
  });

  it.each([
    "",
    "Editor",
    "1abc",
    "a_b",
    "a/b",
    "a.b",
    "-a",
    "a b",
    "a".repeat(64),
    "ünï",
  ])("validateUploadPurposes rejects the key %j", (key) => {
    setModules([purpose(key)]);

    expect(() => validateUploadPurposes()).toThrow(
      `Upload purpose key ${key} is not a valid storage namespace`,
    );
  });

  it.each(["a", "editor-image", "a-", "a1", "a".repeat(63)])(
    "validateUploadPurposes accepts the key %j",
    (key) => {
      setModules([purpose(key)]);

      expect(() => validateUploadPurposes()).not.toThrow();
      expect(listUploadPurposes().map((entry) => entry.key)).toEqual([key]);
    },
  );

  it("listUploadPurposes skips a nonconforming purpose, returns the others and logs one error naming the key", () => {
    setModules([purpose("profile_image"), purpose("valid-purpose")]);

    expect(listUploadPurposes().map((entry) => entry.key)).toEqual([
      "valid-purpose",
    ]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0]![0]).toBe(
      "Upload purpose skipped: not a valid storage namespace",
    );
    expect(JSON.stringify(mockLogger.error.mock.calls[0])).toContain(
      "profile_image",
    );
  });

  it("logs one error for each skipped purpose", () => {
    setModules([purpose("Bad_One"), purpose("Bad_Two"), purpose("good")]);

    listUploadPurposes();

    expect(mockLogger.error).toHaveBeenCalledTimes(2);
  });

  it("maxUploadBytes ignores a nonconforming purpose with the largest limit", () => {
    setModules([
      purpose("profile_image", 99999),
      purpose("valid-purpose", 700),
    ]);

    expect(maxUploadBytes()).toBe(700);
  });

  it("resolveUploadPurpose returns null for a nonconforming purpose key", () => {
    setModules([purpose("profile_image")]);

    expect(resolveUploadPurpose("profile_image")).toBeNull();
  });

  test.prop([
    fc
      .stringMatching(/^[a-z][a-z0-9-]{0,62}$/)
      .filter((key) => key !== "m0" && key !== "bez-celow"),
  ])("accepts every key that matches the namespace shape", (key) => {
    setModules([purpose(key)]);

    expect(() => validateUploadPurposes()).not.toThrow();
  });

  it("no longer exports objectKey", () => {
    expect("objectKey" in uploadPurposesModule).toBe(false);
  });
});

describe("the size limit of an upload purpose", () => {
  const notes = (maxBytes: number) => ({
    key: "notes",
    mimeTypes: ["image/png"],
    maxBytes,
    visibility: "organization",
  });

  it.each([1, 2_147_483_647])("accepts %d bytes", (maxBytes) => {
    setModules([notes(maxBytes)]);

    expect(() => validateUploadPurposes()).not.toThrow();
    expect(listUploadPurposes()).toEqual([
      {
        key: "notes",
        mimeTypes: ["image/png"],
        maxBytes,
        visibility: "organization",
      },
    ]);
  });

  it.each([
    [
      2_147_483_648,
      "Upload purpose notes allows 2147483648 bytes, the limit is 2147483647",
    ],
    [0, "Upload purpose notes has an invalid maxBytes: 0"],
    [-1, "Upload purpose notes has an invalid maxBytes: -1"],
    [1.5, "Upload purpose notes has an invalid maxBytes: 1.5"],
    [Number.NaN, "Upload purpose notes has an invalid maxBytes: NaN"],
    [
      Number.POSITIVE_INFINITY,
      "Upload purpose notes has an invalid maxBytes: Infinity",
    ],
  ])("refuses %d bytes and names the purpose", (maxBytes, message) => {
    setModules([editorImage], [notes(maxBytes)]);

    expect(() => validateUploadPurposes()).toThrow(new Error(message));
    expect(() => listUploadPurposes()).toThrow(new Error(message));
  });

  test.prop([fc.integer({ min: 1, max: 2_147_483_647 })])(
    "accepts every whole number of bytes the database can record",
    (maxBytes) => {
      setModules([notes(maxBytes)]);

      expect(() => validateUploadPurposes()).not.toThrow();
    },
  );
});
