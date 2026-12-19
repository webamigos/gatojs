import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/i18n/config", () => ({
  locales: ["pl", "en"],
  defaultLocale: "pl",
}));
vi.mock("@/env", () => ({
  env: { APP_URL: "https://app.example.com", TARGET_ENV: "test" },
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "pl"),
}));
vi.mock("@/gato.fonts", () => ({ fontVariables: "font-x" }));
vi.mock("@/app/fonts/fonts", () => ({ fontVariables: "font-core" }));

type Element = {
  type: unknown;
  props: { suppressHydrationWarning?: boolean; children?: unknown };
};

async function renderRootHtml(): Promise<Element> {
  const layout = (await import("../layout")) as {
    default: (props: { children: unknown }) => Promise<Element>;
  };
  return layout.default({ children: null });
}

function bodyOf(html: Element): Element | undefined {
  const children = ([] as unknown[]).concat(html.props.children);
  return children.find(
    (child): child is Element =>
      typeof child === "object" &&
      child !== null &&
      (child as Element).type === "body",
  );
}

describe("root layout hydration", () => {
  it("suppresses hydration warnings on <html>", async () => {
    const html = await renderRootHtml();

    expect(html.type).toBe("html");
    expect(html.props.suppressHydrationWarning).toBe(true);
  });

  it("suppresses hydration warnings on <body> for attributes added by browser extensions", async () => {
    const html = await renderRootHtml();
    const body = bodyOf(html);

    expect(body?.type).toBe("body");
    expect(body?.props.suppressHydrationWarning).toBe(true);
  });
});
