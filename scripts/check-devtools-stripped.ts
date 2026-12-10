import { checkDevtoolsStripped } from "./lib/check-devtools-stripped";

const { ok, problems } = checkDevtoolsStripped(process.cwd());
for (const problem of problems) {
  process.stderr.write(`${problem}\n`);
}
process.exit(ok ? 0 : 1);
