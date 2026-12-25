import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));

export async function bundleCli(input: {
  outfile: string;
  distribution: "npm" | "bundle";
  version: string;
}): Promise<void> {
  await build({
    entryPoints: [join(here, "../bin.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: input.outfile,
    banner: {
      js: [
        "#!/usr/bin/env node",
        'import { createRequire } from "node:module";',
        "const require = createRequire(import.meta.url);",
      ].join("\n"),
    },
    define: {
      __CLI_DISTRIBUTION__: JSON.stringify(input.distribution),
      __CLI_VERSION__: JSON.stringify(input.version),
    },
    logLevel: "silent",
  });
}
