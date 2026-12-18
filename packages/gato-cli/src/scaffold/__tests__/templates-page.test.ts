import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { pageTemplate } from "../templates/page.js";

function page(segments: string[], titleKey: string): string {
  return pageTemplate({ feature: "notes", segments, titleKey, query: null });
}

function inOrder(source: string, steps: string[]): void {
  const positions = steps.map((step) => source.indexOf(step));
  for (const position of positions) {
    expect(position).toBeGreaterThanOrEqual(0);
  }
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
}

describe("pageTemplate for a path with a param", () => {
  const source = page(["notes", "[id]"], "page-notes-id");

  it("names the component after the segments, with By before a param", () => {
    expect(source).toContain(
      "export default async function NotesByIdPage({ params }: NotesByIdPageProps) {",
    );
    expect(source).not.toContain("function NotesPage");
  });

  it("types the params with the locale and the route param", () => {
    expect(source).toContain(
      "interface NotesByIdPageProps {\n  params: Promise<{ locale: string; id: string }>;\n}\n",
    );
  });

  it("sets the locale, checks module access, loads the texts, then renders the heading key", () => {
    inOrder(source, [
      "setRequestLocale(locale);",
      'await requireModuleAccess("notes");',
      'getTranslations("notes")',
      '{t("page-notes-id")}',
    ]);
  });

  it("imports the guard from its module and touches no data", () => {
    expect(source).toContain(
      'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    );
    expect(source).not.toContain("organizationId");
    expect(source).not.toMatch(/prisma/i);
    expect(source).not.toContain("//");
    expect(source).not.toContain("notFound");
  });
});

describe("pageTemplate naming and params", () => {
  it("keeps NotesPage for a path of one segment", () => {
    const source = page(["notes"], "page-notes");
    expect(source).toContain("export default async function NotesPage(");
    expect(source).toContain("params: Promise<{ locale: string }>;");
    expect(source).toContain('{t("page-notes")}');
  });

  it("joins every segment into the component name and keeps a trailing static segment", () => {
    const source = page(["notes", "[id]", "edit"], "page-notes-id-edit");
    expect(source).toContain(
      "export default async function NotesByIdEditPage(",
    );
    expect(source).toContain("interface NotesByIdEditPageProps {");
    expect(source).toContain('{t("page-notes-id-edit")}');
  });

  it("names a hyphenated segment in Pascal case", () => {
    const source = page(["time-off", "archive"], "page-time-off-archive");
    expect(source).toContain(
      "export default async function TimeOffArchivePage(",
    );
  });

  it("capitalises the first letter of a camelCase param after By", () => {
    const source = page(["notes", "[noteId]"], "page-notes-noteId");
    expect(source).toContain(
      "export default async function NotesByNoteIdPage(",
    );
    expect(source).toContain(
      "params: Promise<{ locale: string; noteId: string }>;",
    );
  });

  it("lists every param of a nested path in order", () => {
    const source = page(
      ["notes", "[noteId]", "tags", "[tagId]"],
      "page-notes-noteId-tags-tagId",
    );
    expect(source).toContain(
      "params: Promise<{ locale: string; noteId: string; tagId: string }>;",
    );
    expect(source).toContain(
      "export default async function NotesByNoteIdTagsByTagIdPage(",
    );
  });

  it("wraps the signature when it passes 80 columns, as Prettier does", () => {
    const source = page(["notes", "[noteId]", "tags", "[tagId]"], "page-x");
    expect(source).toContain(
      "export default async function NotesByNoteIdTagsByTagIdPage({\n  params,\n}: NotesByNoteIdTagsByTagIdPageProps) {\n",
    );
  });

  test.prop([
    fc
      .stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
      .filter((name) => name.length >= 2 && name.length <= 30),
  ])("guards every page with requireModuleAccess of its feature", (feature) => {
    const source = pageTemplate({
      feature,
      segments: [feature, "[id]"],
      titleKey: `page-${feature}-id`,
      query: null,
    });
    expect(source).toContain(`  await requireModuleAccess("${feature}");\n`);
    expect(source).toContain(`getTranslations("${feature}")`);
    expect(source).toContain(`{t("page-${feature}-id")}`);
    expect(source).not.toContain("//");
  });
});
