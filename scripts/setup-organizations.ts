/* eslint-disable no-console -- a command-line script: the console is its output */
import dotenv from "dotenv";
import { requireDatabaseUrl } from "./lib/missing-env-file";
import { printScriptError } from "./lib/print-script-error";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function main(): Promise<number> {
  requireDatabaseUrl(process.env);
  const { setupOrganizationsCommand } =
    await import("./lib/setup-organizations");
  const { missingOrganizationSetups, runMissingOrganizationSetups } =
    await import("@/shared/lib/modules/setup");
  const { prisma } = await import("@/shared/lib/prisma");

  try {
    return await setupOrganizationsCommand(process.argv.slice(2), {
      missing: missingOrganizationSetups,
      run: runMissingOrganizationSetups,
      log: (line) => console.log(line),
      error: (line) => console.error(line),
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    printScriptError(error);
    process.exit(1);
  },
);
