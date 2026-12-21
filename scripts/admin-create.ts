/* eslint-disable no-console -- a command-line script: the console is its output */
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import dotenv from "dotenv";
import type { AdminCreateOptions } from "./lib/admin-create";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`${question} `);
    return /^(t|tak|y|yes)$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      password: { type: "string" },
      name: { type: "string" },
      "org-name": { type: "string" },
      role: { type: "string" },
      yes: { type: "boolean", default: false },
    },
  });

  const email = values.email ?? process.env.ADMIN_EMAIL;
  if (!email) {
    console.error("Pass --email or set ADMIN_EMAIL");
    process.exit(1);
  }

  const { adminCreate } = await import("./lib/admin-create");
  const { prisma } = await import("@/shared/lib/prisma");
  const { env } = await import("@/env");
  const { defaultLocale } = await import("@/i18n/config");
  const { passwordEnabled } = await import("@/shared/lib/app/password-enabled");
  const { signInPageUrl } = await import("@/shared/lib/auth/magic-link-url");

  try {
    const result = await adminCreate({
      email,
      password: values.password ?? process.env.ADMIN_PASSWORD,
      name: values.name,
      orgName: values["org-name"],
      role: values.role as AdminCreateOptions["role"],
      yes: values.yes,
      interactive: process.stdout.isTTY === true,
      confirm,
    });
    console.log(
      result.createdUser
        ? `Created administrator ${email}`
        : `Administrator ${email} is ready`,
    );
    console.log(
      result.createdOrganization
        ? `Created organization ${result.organizationId}`
        : `Organization ${result.organizationId}`,
    );
    if (result.generatedPassword) {
      console.log(
        `Generated password (shown once): ${result.generatedPassword}`,
      );
    }
    if (!passwordEnabled()) {
      const signInUrl = signInPageUrl({
        appUrl: env.APP_URL,
        locale: defaultLocale,
        email,
      });
      console.log(`Sign in at ${signInUrl}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(async (error: unknown) => {
  const { AdminCreateError } = await import("./lib/admin-create");
  if (error instanceof AdminCreateError && error.generatedPassword) {
    console.error(
      `The user was created. Generated password (shown once): ${error.generatedPassword}`,
    );
  }
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
