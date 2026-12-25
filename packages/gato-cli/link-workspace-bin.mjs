import { mkdirSync, writeFileSync } from "node:fs";

// WHY: npm links the bin of a workspace only when its file exists, and dist/ is not in git.
// npm also runs prepare while packing, where dist/ must keep the bundle that prepack built.
if (["install", "ci"].includes(process.env.npm_command)) {
  mkdirSync("dist", { recursive: true });
  writeFileSync(
    "dist/gato.mjs",
    '#!/usr/bin/env node\nimport "../../../.gato/bin/gato.mjs";\n',
  );
}
