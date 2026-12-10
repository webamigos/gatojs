// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  DEVTOOLS_CLIENT_SPECIFIER,
  DEVTOOLS_STUB_PATH,
  withDevtoolsStripped,
} from "../strip-client";

class FakeReplacementPlugin {
  constructor(
    public readonly resourceRegExp: RegExp,
    public readonly newResource: string,
  ) {}
}

type WebpackHook = (
  config: { plugins: unknown[] },
  options: { webpack: { NormalModuleReplacementPlugin: unknown } },
) => { plugins: unknown[] };

function runWebpackHook(previous?: WebpackHook) {
  const config = withDevtoolsStripped(
    {
      turbopack: { resolveAlias: { "next-intl/config": "./i18n.ts" } },
      webpack: previous,
    } as never,
    "/repo",
  );
  const webpackConfig = { plugins: [] as unknown[] };
  const result = (config.webpack as unknown as WebpackHook)(webpackConfig, {
    webpack: { NormalModuleReplacementPlugin: FakeReplacementPlugin },
  });
  return { result, webpackConfig };
}

describe("strip-client constants", () => {
  it("names the exact specifier and the stub path", () => {
    expect(DEVTOOLS_CLIENT_SPECIFIER).toBe("@/features/devtools/client");
    expect(DEVTOOLS_STUB_PATH).toBe("./src/features/devtools/client/stub.tsx");
  });
});

describe("withDevtoolsStripped turbopack alias", () => {
  it("maps the exact specifier to the stub and keeps existing aliases", () => {
    const config = withDevtoolsStripped(
      {
        turbopack: { resolveAlias: { "next-intl/config": "./i18n.ts" } },
      } as never,
      "/repo",
    );

    expect(config.turbopack?.resolveAlias).toEqual({
      "next-intl/config": "./i18n.ts",
      "@/features/devtools/client": "./src/features/devtools/client/stub.tsx",
    });
  });

  it("works on a config without turbopack settings", () => {
    const config = withDevtoolsStripped({}, "/repo");

    expect(config.turbopack?.resolveAlias).toEqual({
      "@/features/devtools/client": "./src/features/devtools/client/stub.tsx",
    });
  });

  it("keeps unrelated config keys", () => {
    const config = withDevtoolsStripped(
      { serverExternalPackages: ["bullmq", "ioredis"] },
      "/repo",
    );

    expect(config.serverExternalPackages).toEqual(["bullmq", "ioredis"]);
  });
});

describe("withDevtoolsStripped webpack hook", () => {
  it("pushes exactly one replacement plugin pointing at the stub under the root", () => {
    const { webpackConfig } = runWebpackHook();

    expect(webpackConfig.plugins).toHaveLength(1);
    const plugin = webpackConfig.plugins[0] as FakeReplacementPlugin;
    expect(plugin).toBeInstanceOf(FakeReplacementPlugin);
    expect(plugin.newResource).toBe(
      "/repo/src/features/devtools/client/stub.tsx",
    );
  });

  it("matches only the exact specifier", () => {
    const { webpackConfig } = runWebpackHook();
    const { resourceRegExp } = webpackConfig
      .plugins[0] as FakeReplacementPlugin;

    expect(resourceRegExp.test("@/features/devtools/client")).toBe(true);
    expect(resourceRegExp.test("@/features/devtools/client/stub")).toBe(false);
    expect(resourceRegExp.test("@/features/devtools/clients")).toBe(false);
    expect(resourceRegExp.test("x@/features/devtools/client")).toBe(false);
    expect(resourceRegExp.test("@/features/devtools/client/index")).toBe(false);
  });

  it("calls the previous hook with the same arguments and returns its result", () => {
    const previousResult = { plugins: ["from-previous"] };
    const previous = vi.fn((config: unknown, options: unknown) => {
      void config;
      void options;
      return previousResult;
    });

    const { result, webpackConfig } = runWebpackHook(previous as never);

    expect(previous).toHaveBeenCalledTimes(1);
    expect(previous.mock.calls[0]?.[0]).toBe(webpackConfig);
    expect(result.plugins).toContain("from-previous");
  });
});
