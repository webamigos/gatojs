import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

const { modules } = vi.hoisted(() => ({ modules: [] as unknown[] }));

vi.mock("@/modules.data.generated", () => ({ modules }));

import {
  maxUploadBytes,
  resolveUploadPurpose,
  validateUploadPurposes,
} from "../upload-purposes";

type Visibility = "public" | "organization" | "server";

function declare(...purposes: [string, Visibility, number][]): void {
  modules.splice(0, modules.length, {
    key: "test-reports",
    nav: [],
    routePrefixes: [],
    uploadPurposes: purposes.map(([key, visibility, maxBytes]) => ({
      key,
      mimeTypes: ["application/pdf"],
      maxBytes,
      visibility,
    })),
  });
}

describe("the limit of a request from a browser", () => {
  it.each(["public", "organization"] as const)(
    "is 2 MB with a %s purpose at 2 MB and a purpose of the server at 200 MB",
    (visibility) => {
      declare(
        ["report-file", "server", 209_715_200],
        ["image", visibility, 2_097_152],
      );

      expect(maxUploadBytes()).toBe(2_097_152);
    },
  );

  it("is the largest limit of the purposes that a browser may use", () => {
    declare(
      ["image", "public", 2_097_152],
      ["report-file", "server", 209_715_200],
      ["document", "organization", 5_242_880],
    );

    expect(maxUploadBytes()).toBe(5_242_880);
  });

  it("is 0 when every purpose is of the server", () => {
    declare(
      ["report-file", "server", 209_715_200],
      ["payslip", "server", 1_048_576],
    );

    expect(maxUploadBytes()).toBe(0);
  });

  test.prop([
    fc.integer({ min: 1, max: 2_147_483_647 }),
    fc.integer({ min: 1, max: 2_147_483_647 }),
  ])(
    "does not depend on the limit of a purpose of the server",
    (ofServer, ofBrowser) => {
      declare(
        ["report-file", "server", ofServer],
        ["image", "public", ofBrowser],
      );

      expect(maxUploadBytes()).toBe(ofBrowser);
    },
  );
});

describe("a purpose of the server", () => {
  it("is valid and code on the server finds it with its own limit", () => {
    declare(["report-file", "server", 209_715_200]);

    expect(() => validateUploadPurposes()).not.toThrow();
    expect(resolveUploadPurpose("report-file")).toEqual({
      key: "report-file",
      mimeTypes: ["application/pdf"],
      maxBytes: 209_715_200,
      visibility: "server",
    });
  });
});
