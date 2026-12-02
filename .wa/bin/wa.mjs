#!/usr/bin/env node
import { readFileSync } from "node:fs";

const stubUrl = new URL("../../kit/kit.json", import.meta.url);
const { version } = JSON.parse(readFileSync(stubUrl, "utf8"));

process.stderr.write(
  `GatoJS ${version} moved to the .gato/ layout. Update with the new CLI: npx gato-cli@latest update ${version}\n`,
);
process.exitCode = 1;
