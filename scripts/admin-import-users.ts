import dotenv from "dotenv";
import { requireDatabaseUrl } from "./lib/missing-env-file";
import { printScriptError } from "./lib/print-script-error";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function main(): Promise<number> {
  requireDatabaseUrl(process.env);
  const { importPeopleCommand } = await import("./lib/admin-import-users");
  const { prisma } = await import("@/shared/lib/prisma");
  try {
    return await importPeopleCommand(process.argv.slice(2), {
      log: (line) => process.stdout.write(`${line}\n`),
      error: (line) => process.stderr.write(`${line}\n`),
    });
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    printScriptError(error);
    process.exit(1);
  });
