// @vitest-environment node
import path from "node:path";
import { build, type BuildOptions, type Metafile } from "esbuild";
import { describe, expect, it } from "vitest";
import {
  WORKER_EXTERNALS,
  WORKER_STUBS,
  workerBuildOptions,
} from "../esbuild-options";

const root = process.cwd();
const outfile = path.join(root, ".worker", "options-test", "worker.mjs");

async function bundleSource(contents: string): Promise<Metafile> {
  const options: BuildOptions = {
    ...workerBuildOptions({ root, outfile }),
    entryPoints: undefined,
    stdin: {
      contents,
      resolveDir: root,
      sourcefile: "worker-options-entry.ts",
      loader: "ts",
    },
    write: false,
    logLevel: "silent",
  };
  const result = await build(options);
  if (result.metafile === undefined) {
    throw new Error("metafile missing");
  }
  return result.metafile;
}

function outputImports(metafile: Metafile) {
  return Object.values(metafile.outputs).flatMap((output) => output.imports);
}

describe("WORKER_EXTERNALS", () => {
  it("lists only the optional native modules", () => {
    expect([...WORKER_EXTERNALS].sort()).toStrictEqual([
      "@valkey/valkey-glide",
      "msgpackr-extract",
      "pg-native",
    ]);
  });
});

describe("WORKER_STUBS", () => {
  it("maps every stubbed specifier to its stub file", () => {
    expect(WORKER_STUBS).toStrictEqual({
      "server-only": "src/features/jobs/worker/stubs/server-only.ts",
      "next/cache": "src/features/jobs/worker/stubs/next-cache.ts",
      "next/headers": "src/features/jobs/worker/stubs/next-headers.ts",
      "next/navigation": "src/features/jobs/worker/stubs/next-navigation.ts",
      "next-intl/server": "src/features/jobs/worker/stubs/next-intl-server.ts",
      "next-intl/navigation":
        "src/features/jobs/worker/stubs/next-intl-navigation.ts",
      "@/i18n/routing": "src/features/jobs/worker/stubs/i18n-routing.ts",
    });
  });
});

describe("workerBuildOptions", () => {
  const options = workerBuildOptions({ root, outfile });

  it("bundles an ESM file for node22 with a metafile", () => {
    expect(options).toMatchObject({
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      metafile: true,
      outfile,
    });
  });

  it("compiles JSX with the automatic runtime", () => {
    expect(options.jsx).toBe("automatic");
    expect(options.jsxDev).not.toBe(true);
  });

  it("starts from the worker entry", () => {
    expect(options.entryPoints).toStrictEqual([
      path.join(root, "src/features/jobs/worker/main.ts"),
    ]);
  });

  it("keeps only WORKER_EXTERNALS external and never every package", () => {
    expect([...(options.external ?? [])].sort()).toStrictEqual([
      "@valkey/valkey-glide",
      "msgpackr-extract",
      "pg-native",
    ]);
    expect(options.packages).not.toBe("external");
  });
});

describe("the worker resolve plugin", () => {
  it("replaces every stubbed specifier with its stub file", async () => {
    const metafile = await bundleSource(
      [
        'import "server-only";',
        'import { headers } from "next/headers";',
        'import { notFound } from "next/navigation";',
        'import { revalidatePath } from "next/cache";',
        'import { getLocale } from "next-intl/server";',
        'import { createNavigation } from "next-intl/navigation";',
        'import { redirect } from "@/i18n/routing";',
        "export const used = [headers, notFound, revalidatePath, getLocale, createNavigation, redirect];",
      ].join("\n"),
    );
    const inputs = Object.keys(metafile.inputs);

    expect(inputs).toEqual(
      expect.arrayContaining([
        "src/features/jobs/worker/stubs/server-only.ts",
        "src/features/jobs/worker/stubs/next-headers.ts",
        "src/features/jobs/worker/stubs/next-navigation.ts",
        "src/features/jobs/worker/stubs/next-cache.ts",
        "src/features/jobs/worker/stubs/next-intl-server.ts",
        "src/features/jobs/worker/stubs/next-intl-navigation.ts",
        "src/features/jobs/worker/stubs/i18n-routing.ts",
      ]),
    );
    expect(
      inputs.filter(
        (input) =>
          /(^|\/)node_modules\/next\//.test(input) ||
          /(^|\/)node_modules\/next-intl\//.test(input) ||
          /(^|\/)node_modules\/server-only\//.test(input) ||
          input === "src/i18n/routing.ts",
      ),
    ).toStrictEqual([]);
  });

  it("maps @/ to src/", async () => {
    const metafile = await bundleSource(
      'export { WorkerUnavailableError } from "@/shared/lib/jobs/worker-unavailable-error";',
    );

    expect(Object.keys(metafile.inputs)).toContain(
      "src/shared/lib/jobs/worker-unavailable-error.ts",
    );
  });

  it("bundles @gatojs workspace packages from their TypeScript source", async () => {
    const metafile = await bundleSource(
      'export { redisUrl } from "@gatojs/env";',
    );

    expect(
      Object.keys(metafile.inputs).some((input) =>
        /(^|\/)env\/src\/[^/]+\.ts$/.test(input),
      ),
    ).toBe(true);
    expect(
      outputImports(metafile).filter((entry) =>
        entry.path.startsWith("@gatojs/"),
      ),
    ).toStrictEqual([]);
  });

  it("bundles ordinary npm packages instead of leaving them external", async () => {
    const metafile = await bundleSource('export { z } from "zod";');

    expect(
      Object.keys(metafile.inputs).some((input) =>
        /(^|\/)node_modules\/zod\//.test(input),
      ),
    ).toBe(true);
    expect(
      outputImports(metafile).filter((entry) => entry.path === "zod"),
    ).toStrictEqual([]);
  });

  it("leaves WORKER_EXTERNALS and Node built-ins external", async () => {
    const metafile = await bundleSource(
      [
        'import "pg-native";',
        'import "msgpackr-extract";',
        'import "@valkey/valkey-glide";',
        'export { readFileSync } from "node:fs";',
      ].join("\n"),
    );
    const externals = outputImports(metafile)
      .filter((entry) => entry.external === true)
      .map((entry) => entry.path);

    expect(externals).toEqual(
      expect.arrayContaining([
        "pg-native",
        "msgpackr-extract",
        "@valkey/valkey-glide",
        "node:fs",
      ]),
    );
  });

  it("bundles next/link when it is not stubbed", async () => {
    const metafile = await bundleSource('import "next/link";');

    expect(
      Object.keys(metafile.inputs).some((input) =>
        /(^|\/)node_modules\/next\//.test(input),
      ),
    ).toBe(true);
  });

  it("injects a createRequire banner into the ESM output", () => {
    const options = workerBuildOptions({ root, outfile });

    expect(options.banner?.js).toContain("createRequire");
  });
});
