import { runPurgeCli } from "./purge";

runPurgeCli({
  argv: process.argv.slice(2),
  env: process.env,
  io: {
    info: (message) => process.stdout.write(`${message}\n`),
    error: (message) => process.stderr.write(`${message}\n`),
  },
})
  .then((exitCode) => process.exit(exitCode))
  .catch((error: unknown) => {
    process.stderr.write(`jobs:purge failed: ${String(error)}\n`);
    process.exit(1);
  });
