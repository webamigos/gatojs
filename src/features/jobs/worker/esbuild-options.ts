import path from "node:path";
import type { BuildOptions, Plugin } from "esbuild";

export const WORKER_ENTRY = "src/features/jobs/worker/main.ts";

export const WORKER_EXTERNALS: readonly string[] = [
  "pg-native",
  "msgpackr-extract",
  "@valkey/valkey-glide",
];

export const WORKER_STUBS: Readonly<Record<string, string>> = {
  "server-only": "src/features/jobs/worker/stubs/server-only.ts",
  "next/cache": "src/features/jobs/worker/stubs/next-cache.ts",
  "next/headers": "src/features/jobs/worker/stubs/next-headers.ts",
  "next/navigation": "src/features/jobs/worker/stubs/next-navigation.ts",
  "next-intl/server": "src/features/jobs/worker/stubs/next-intl-server.ts",
  "next-intl/navigation":
    "src/features/jobs/worker/stubs/next-intl-navigation.ts",
  "@/i18n/routing": "src/features/jobs/worker/stubs/i18n-routing.ts",
};

const SOURCE_ALIAS = "@/";
const ESM_REQUIRE_BANNER =
  'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);';

function workerResolvePlugin(root: string): Plugin {
  return {
    name: "worker-resolve",
    setup(build) {
      build.onResolve(
        { filter: /^(@\/|server-only$|next\/|next-intl\/)/ },
        (args) => {
          const stub = WORKER_STUBS[args.path];
          if (stub !== undefined) {
            return { path: path.join(root, stub) };
          }
          if (!args.path.startsWith(SOURCE_ALIAS)) {
            return undefined;
          }
          return build.resolve(
            path.join(root, "src", args.path.slice(SOURCE_ALIAS.length)),
            { kind: args.kind, resolveDir: args.resolveDir },
          );
        },
      );
    },
  };
}

export function workerBuildOptions(input: {
  root: string;
  outfile: string;
}): BuildOptions {
  return {
    absWorkingDir: input.root,
    entryPoints: [path.join(input.root, WORKER_ENTRY)],
    outfile: input.outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    metafile: true,
    external: [...WORKER_EXTERNALS],
    banner: { js: ESM_REQUIRE_BANNER },
    plugins: [workerResolvePlugin(input.root)],
    logLevel: "warning",
  };
}
