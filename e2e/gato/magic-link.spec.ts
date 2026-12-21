import { randomUUID } from "node:crypto";
import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";
import { E2E_ADMIN, MAILPIT_URL } from "../env";
import {
  clearMailbox,
  escapeRegExp,
  extractLink,
  getLastMail,
  LABELS,
  setNewPassword,
  signIn,
  t,
} from "../helpers";

const MAGIC_USER = {
  name: "Magda Linkowa",
  email: `magic-${randomUUID().slice(0, 8)}@test.pl`,
  password: "MagdaPassword123!",
};

const HOME_PATH = "/dashboard";
const LINK_LIFETIME_MINUTES = 15;
const NO_MAIL_WAIT_MS = 3_000;

function collectPolicyViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(`${message.type()}: ${message.text()}`);
    }
  });
  return violations;
}

async function mailCountTo(address: string): Promise<number> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const body = (await response.json()) as {
    messages: { To: { Address: string }[] }[];
  };
  return body.messages.filter((message) =>
    message.To.some(
      (recipient) => recipient.Address.toLowerCase() === address.toLowerCase(),
    ),
  ).length;
}

async function requestMagicLink(page: Page, email: string): Promise<void> {
  // WHY: production builds rate limit /sign-in/* per IP and other specs in the project
  // sign in right before this one; retry until the window passes.
  await expect(async () => {
    await page.goto("/sign-in");
    await page.getByLabel(LABELS.email).fill(email);
    await page
      .getByRole("button", { name: t("auth.magic-link-submit") })
      .click();
    await expect(
      page.getByText(
        t("auth.magic-link-sent", {
          email,
          minutes: LINK_LIFETIME_MINUTES,
        }),
      ),
    ).toBeVisible({ timeout: 5_000 });
  }).toPass({ intervals: [1_000, 3_000, 5_000], timeout: 30_000 });
}

function verifyUrlFor(token: string): string {
  return `/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=%2Fdashboard&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link`;
}

test.describe.configure({ mode: "serial" });

test.describe("magic link sign-in on the overlay build", () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(LABELS.inviteName).fill(MAGIC_USER.name);
    await dialog.getByLabel(LABELS.inviteEmail).fill(MAGIC_USER.email);
    await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
    await expect(page.getByText(LABELS.invited)).toBeVisible();

    const invitation = await getLastMail(MAGIC_USER.email);
    await page.context().clearCookies();
    await setNewPassword(
      page,
      extractLink(invitation, "/api/auth/reset-password/"),
      MAGIC_USER.password,
    );
    await page.close();
  });

  test("an invited user signs in with the mailed link, the used link is refused, and no policy violation is logged", async ({
    page,
  }) => {
    const violations = collectPolicyViolations(page);
    await clearMailbox();

    await requestMagicLink(page, MAGIC_USER.email);

    await expect
      .poll(async () => (await getLastMail(MAGIC_USER.email)).Subject)
      .toBe(t("auth.emails.magic-link.subject"));
    const mail = await getLastMail(MAGIC_USER.email);
    const link = extractLink(mail, "/magic-link?token=");
    const token = new URL(link).searchParams.get("token");
    expect(token).toBeTruthy();

    await page.goto(link);
    await expect(
      page.getByText(t("auth.magic-link-continue-title"), { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: t("auth.magic-link-continue", { email: MAGIC_USER.email }),
      })
      .click();

    await page.waitForURL(new RegExp(`${escapeRegExp(HOME_PATH)}$`));
    await page
      .locator('aside [data-slot="popover-trigger"]')
      .filter({ has: page.getByText(MAGIC_USER.name, { exact: true }) })
      .click();
    await expect(
      page.getByText(MAGIC_USER.email, { exact: true }),
    ).toBeVisible();

    await page.context().clearCookies();
    await page.goto(link);
    await expect(
      page.getByText(t("auth.error-magic-link-invalid")),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: t("auth.magic-link-continue", { email: MAGIC_USER.email }),
      }),
    ).toHaveCount(0);
    await expect(page.getByText(MAGIC_USER.email)).toHaveCount(0);

    await page.goto(verifyUrlFor(token!));
    await expect(page).toHaveURL(
      /\/sign-in\?method=magic-link&error=INVALID_TOKEN/,
    );
    await expect(
      page.getByText(t("auth.error-magic-link-invalid")),
    ).toBeVisible();

    expect(violations).toEqual([]);
  });

  test("an unknown address gets the same inbox answer and no mail", async ({
    page,
  }) => {
    const nobody = `nobody-${randomUUID().slice(0, 8)}@example.com`;

    await requestMagicLink(page, nobody);

    await page.waitForTimeout(NO_MAIL_WAIT_MS);
    expect(await mailCountTo(nobody)).toBe(0);
  });
});
