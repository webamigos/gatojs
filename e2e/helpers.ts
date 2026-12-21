import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type ConsoleMessage, type Page } from "@playwright/test";
import IntlMessageFormat from "intl-messageformat";
import { defaultLocale, locales } from "@/i18n/config";
import { appEnv, E2E_PORTS, MAILPIT_URL } from "./env";
import { label, type Messages } from "./labels";

type MessageValues = Record<string, string | number>;

// WHY: the message registry imports the Prisma client, which Playwright's CommonJS
// loader cannot load; tsx reads the messages in a child process instead.
function loadMessagesByLocale(): Record<string, Messages> {
  const directory = mkdtempSync(join(tmpdir(), "gato-e2e-messages-"));
  const file = join(directory, "messages.json");
  try {
    execFileSync("npx", ["tsx", "e2e/write-messages.ts", file], {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        ...appEnv({
          port: E2E_PORTS.core,
          multiOrg: false,
          publicSignup: false,
        }),
      },
    });
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, Messages>;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const MESSAGES_BY_LOCALE = loadMessagesByLocale();

export const ENGLISH_CONFIGURED = (locales as readonly string[]).includes("en");

export function messagesIn(locale: string): Messages {
  const messages = MESSAGES_BY_LOCALE[locale];
  if (messages === undefined) {
    throw new Error(`e2e label: locale "${locale}" is not configured`);
  }
  return messages;
}

export function text(
  locale: string,
  key: string,
  values?: MessageValues,
): string {
  const message = label(messagesIn(locale), key);
  if (values === undefined) {
    return message;
  }
  return String(new IntlMessageFormat(message, locale).format(values));
}

export function t(key: string, values?: MessageValues): string {
  return text(defaultLocale, key, values);
}

export function en(key: string, values?: MessageValues): string {
  return text("en", key, values);
}

export function localePrefix(locale: string): string {
  return locale === defaultLocale ? "" : `/${locale}`;
}

export function collectPolicyViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(`${message.type()}: ${message.text()}`);
    }
  });
  return violations;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const LABELS = {
  email: t("auth.email"),
  name: t("auth.name"),
  signInSubmit: t("auth.sign-in-submit"),
  signUpSubmit: t("auth.sign-up-submit"),
  sendLink: t("auth.send-link"),
  savePassword: t("auth.save-password"),
  inviteUser: t("users.invite-user"),
  inviteName: t("users.name-label"),
  inviteEmail: t("users.email-label"),
  inviteSubmit: t("users.submit"),
  invited: t("users.toast-invited"),
  createOrganization: t("organizations.create-organization"),
  orgSwitcher: t("organizations.switcher-label"),
} as const;

type MailpitAddress = { Address: string };
type MailpitSummary = { ID: string; To: MailpitAddress[]; Subject: string };
type MailpitMessage = {
  ID: string;
  Subject: string;
  HTML: string;
  Text: string;
};

export async function clearMailbox(): Promise<void> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw new Error(`mailpit DELETE /messages returned ${response.status}`);
  }
}

export async function getLastMail(to: string): Promise<MailpitMessage> {
  const recipient = to.toLowerCase();
  let latest: MailpitSummary | undefined;

  await expect
    .poll(
      async () => {
        const response = await fetch(`${MAILPIT_URL}/api/v1/messages`);
        const body = (await response.json()) as { messages: MailpitSummary[] };
        latest = body.messages.find((message) =>
          message.To.some(
            (address) => address.Address.toLowerCase() === recipient,
          ),
        );
        return latest?.ID;
      },
      { message: `no email for ${to}`, timeout: 15_000 },
    )
    .toBeTruthy();

  const response = await fetch(`${MAILPIT_URL}/api/v1/message/${latest!.ID}`);
  return (await response.json()) as MailpitMessage;
}

export function extractLink(mail: MailpitMessage, fragment: string): string {
  const links = [...mail.HTML.matchAll(/href="([^"]+)"/g)].map((match) =>
    match[1].replaceAll("&amp;", "&"),
  );
  const link = links.find((href) => href.includes(fragment));
  if (!link) {
    throw new Error(
      `No link containing ${fragment} in email "${mail.Subject}"`,
    );
  }
  return link;
}

const SIGN_IN_RATE_LIMIT_WINDOW_MS = 10_000;

export async function signIn(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  // WHY: sign-in is rate limited to 3 per 10 s per IP in production builds, and specs
  // sharing a project run back to back; retry until the window passes.
  await expect(async () => {
    await page.goto("/sign-in");
    await page.getByLabel(LABELS.email).fill(email);
    await page.locator("input#password").fill(password);
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await page.waitForURL("**/dashboard", { timeout: 5_000 });
  }).toPass({
    intervals: [1_000, 3_000, 5_000],
    timeout: SIGN_IN_RATE_LIMIT_WINDOW_MS + 15_000,
  });
}

export async function signInThroughApi(
  page: Page,
  baseURL: string,
  email: string,
  password: string,
): Promise<void> {
  // WHY: better-auth allows 3 sign-ins per 10 s per IP in production builds; specs that
  // run after core-auth.spec.ts in the same worker hit 429 and must wait for the window.
  await expect(async () => {
    const response = await page.request.post("/api/auth/sign-in/email", {
      headers: { origin: baseURL },
      data: { email, password },
    });
    expect(response.status()).toBe(200);
  }).toPass({
    intervals: [1_000, 2_000, 4_000],
    timeout: SIGN_IN_RATE_LIMIT_WINDOW_MS + 5_000,
  });
}

export async function signUp(
  page: Page,
  user: { name: string; email: string; password: string },
): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel(LABELS.name).fill(user.name);
  await page.getByLabel(LABELS.email).fill(user.email);
  await page.locator("input#password").fill(user.password);
  const company = page.getByLabel("Company name");
  if ((await company.count()) > 0) {
    await company.fill("Acme");
    await page.getByLabel(/I accept the terms/).check();
  }
  await page.getByRole("button", { name: LABELS.signUpSubmit }).click();
  await page.waitForURL(/\/(sign-in|dashboard)$/);
}

export async function setNewPassword(
  page: Page,
  link: string,
  password: string,
): Promise<void> {
  await page.goto(link);
  await page.locator("input#password").fill(password);
  await page.locator("input#confirm").fill(password);
  await page.getByRole("button", { name: LABELS.savePassword }).click();
  await page.waitForURL("**/sign-in");
}
