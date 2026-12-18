import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { moduleTemplate } from "../templates/module.js";
import { pageTemplate } from "../templates/page.js";

const kebabName = fc
  .stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
  .filter((name) => name.length >= 2 && name.length <= 50);

describe("moduleTemplate", () => {
  it("renders the notes module with one nav item, order 100, the route prefix and empty commands", () => {
    expect(moduleTemplate({ feature: "notes", icon: "box", withPage: true }))
      .toBe(`import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [
    {
      id: "notes.home",
      href: "/notes",
      labelKey: "nav",
      icon: "box",
      order: 100,
    },
  ],
  routePrefixes: ["/notes"],
  commands: [],
});
`);
  });

  it("renders the given icon and a hyphenated feature", () => {
    const source = moduleTemplate({
      feature: "time-off",
      icon: "notebook-pen",
      withPage: true,
    });
    expect(source).toContain('  key: "time-off",\n');
    expect(source).toContain('      id: "time-off.home",\n');
    expect(source).toContain('      href: "/time-off",\n');
    expect(source).toContain('      icon: "notebook-pen",\n');
    expect(source).toContain('  routePrefixes: ["/time-off"],\n');
  });

  it("renders an empty nav without a page", () => {
    const source = moduleTemplate({
      feature: "notes",
      icon: "box",
      withPage: false,
    });
    expect(source).toContain("  nav: [],\n");
    expect(source).not.toContain("notes.home");
    expect(source).not.toContain("labelKey");
    expect(source).toContain('  key: "notes",\n');
    expect(source).toContain("  commands: [],\n");
    expect(source.endsWith("});\n")).toBe(true);
  });

  it("writes no comment", () => {
    const source = moduleTemplate({
      feature: "notes",
      icon: "box",
      withPage: true,
    });
    expect(source).not.toContain("//");
    expect(source).not.toContain("/*");
  });

  test.prop([kebabName])(
    "uses any valid feature name as the key, nav id, href and route prefix",
    (feature) => {
      const source = moduleTemplate({ feature, icon: "box", withPage: true });
      expect(source).toContain(`  key: "${feature}",\n`);
      expect(source).toContain(`      id: "${feature}.home",\n`);
      expect(source).toContain(`      href: "/${feature}",\n`);
      expect(source).toContain(`  routePrefixes: ["/${feature}"],\n`);
    },
  );
});

describe("pageTemplate without a query", () => {
  const page = pageTemplate({
    feature: "notes",
    segments: ["notes"],
    titleKey: "title",
    query: null,
  });

  it("sets the locale, checks module access, loads the feature texts, then renders title and empty", () => {
    const steps = [
      "setRequestLocale(locale);",
      'await requireModuleAccess("notes");',
      'getTranslations("notes")',
      '{t("title")}',
      '{t("empty")}',
    ];
    const positions = steps.map((step) => page.indexOf(step));
    for (const position of positions) {
      expect(position).toBeGreaterThanOrEqual(0);
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("exports NotesPage as the default async component and imports the guard from its module", () => {
    expect(page).toContain("export default async function NotesPage");
    expect(page).toContain(
      'import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";',
    );
  });

  it("touches no data", () => {
    expect(page).not.toContain("organizationId");
    expect(page).not.toMatch(/prisma/i);
    expect(page).not.toContain("//");
  });

  it("names the component after a hyphenated feature", () => {
    const timeOff = pageTemplate({
      feature: "time-off",
      segments: ["time-off"],
      titleKey: "title",
      query: null,
    });
    expect(timeOff).toContain("export default async function TimeOffPage");
    expect(timeOff).toContain('await requireModuleAccess("time-off");');
    expect(timeOff).toContain('getTranslations("time-off")');
  });
});
