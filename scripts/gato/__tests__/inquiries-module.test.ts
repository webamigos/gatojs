// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkInquiry } from "@/features/inquiries/inquiry-check";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readText(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readText(relativePath)) as Record<string, unknown>;
}

describe("the inquiries manifest", () => {
  const manifest = () => readJson("gato/modules/inquiries.json");

  it("is at 0.1.0 and requires the core at 0.129.3 and the modules of contacts and workflows", () => {
    expect(manifest()).toMatchObject({
      name: "inquiries",
      version: "0.1.0",
      requiresCore: ">=0.129.3",
      requires: ["contacts", "workflows"],
    });
  });

  it("brings no dependencies and no variables", () => {
    expect(manifest()).toMatchObject({
      dependencies: {},
      devDependencies: {},
      env: [],
    });
  });

  it("owns its schema, its pages, the group of public forms and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/inquiries.prisma",
      "src/app/[locale]/(app)/inquiries/**",
      "src/app/[locale]/(forms)/**",
      "src/features/inquiries/**",
    ]);
  });

  it("adds its relations to the organization, the person in charge and contacts", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "inquiryForms InquiryForm[]" },
      { model: "Organization", field: "inquiries Inquiry[]" },
      { model: "User", field: "ownedInquiries Inquiry[]" },
      {
        model: "Organization",
        field: "inquirySettings InquirySettings?",
      },
      { model: "Company", field: "inquiries Inquiry[]" },
      { model: "Person", field: "inquiries Inquiry[]" },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.inquiries?.manifest).toMatchObject({
      name: "inquiries",
      version: "0.1.0",
      requires: ["contacts", "workflows"],
    });
  });
});

describe("the inquiries in the repository", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "have a row in the table of modules of %s",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `inquiries`\s*\| \S/m);
    },
  );

  it("ship a check that accepts every inquiry", async () => {
    await expect(
      checkInquiry({
        formId: "0190a000-0000-7000-8000-000000000001",
        email: "anna@example.com",
        name: null,
        phone: null,
        company: null,
        message: "Ten desks",
      }),
    ).resolves.toBe("accept");
  });

  it("leave the check of a project alone in an update", () => {
    expect(readJson("gato/gato.json").seedFiles).toContain(
      "src/features/inquiries/inquiry-check.ts",
    );
  });
});
