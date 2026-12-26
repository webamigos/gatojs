/* eslint-disable no-console -- a command-line script: the console is its output */
import { createInterface } from "node:readline/promises";
import dotenv from "dotenv";
import { requireDatabaseUrl } from "./lib/missing-env-file";
import { printScriptError } from "./lib/print-script-error";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<string>((resolve) => {
    rl.once("close", () => resolve(""));
  });
  try {
    const answer = await Promise.race([rl.question(`${question} `), closed]);
    return /^(t|tak|y|yes)$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  requireDatabaseUrl(process.env);
  const { adminResetTwoFactor, parseAdminResetTwoFactorArgs } =
    await import("./lib/admin-reset-two-factor");
  const { prisma } = await import("@/shared/lib/prisma");
  try {
    const options = parseAdminResetTwoFactorArgs(process.argv.slice(2));
    const { warning } = await adminResetTwoFactor({ ...options, confirm });
    console.log(`Two-factor authentication was reset for ${options.email}`);
    if (warning === "mail-failed") {
      console.warn("It was reset, but the email to the user could not be sent");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  printScriptError(error);
  process.exit(1);
});
