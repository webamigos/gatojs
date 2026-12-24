import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN, MAILPIT_URL } from "../env";
import {
  clearMailbox,
  collectPolicyViolations,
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
  await page.goto("/sign-in");
  await page.getByLabel(LABELS.email).fill(email);
  await page.getByRole("button", { name: t("auth.magic-link-submit") }).click();
  await expect(
    page.getByText(
      t("auth.magic-link-sent", {
        email,
        minutes: LINK_LIFETIME_MINUTES,
      }),
    ),
  ).toBeVisible();
}

test.describe("magic link sign-in on the overlay build", () => {
  test.describe.configure({ mode: "serial" });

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

  test("an invited user sees the landing title as plain text (not a heading), signs in with the mailed link, the used link and the replayed verify request are refused, a verify URL opened from outside the app lands on the landing page, and no policy violation is logged", async ({
    page,
  }) => {
    const violations = collectPolicyViolations(page);
    await clearMailbox();

    await requestMagicLink(page, MAGIC_USER.email);

    const mail = await getLastMail(MAGIC_USER.email);
    expect(mail.Subject).toBe(t("auth.emails.magic-link.subject"));
    const link = extractLink(mail, "/magic-link?token=");

    await page.goto(link);
    await expect(
      page.getByText(t("auth.magic-link-continue-title"), { exact: true }),
    ).toBeVisible();
    const [verifyRequest] = await Promise.all([
      page.waitForRequest(/\/api\/auth\/magic-link\/verify/),
      page
        .getByRole("button", {
          name: t("auth.magic-link-continue", { email: MAGIC_USER.email }),
        })
        .click(),
    ]);
    const verifyUrl = verifyRequest.url();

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

    await page.goto(verifyUrl);
    await expect(page).toHaveURL(/\/magic-link\?token=/);
    await expect(
      page.getByText(t("auth.error-magic-link-invalid")),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: t("auth.magic-link-continue", { email: MAGIC_USER.email }),
      }),
    ).toHaveCount(0);

    await page.evaluate((url) => window.location.assign(url), verifyUrl);
    await expect(page).toHaveURL(
      /\/sign-in\?method=magic-link(&next=%2F[^&/]*)?&error=INVALID_TOKEN/,
    );
    await expect(
      page.getByText(t("auth.error-magic-link-invalid")),
    ).toBeVisible();

    expect(violations).toEqual([]);
  });
});

test.describe("magic link request for an unknown address", () => {
  test("an unknown address gets the same inbox answer and no mail", async ({
    page,
  }) => {
    const nobody = `nobody-${randomUUID().slice(0, 8)}@example.com`;

    await requestMagicLink(page, nobody);

    await page.waitForTimeout(NO_MAIL_WAIT_MS);
    expect(await mailCountTo(nobody)).toBe(0);
  });
});
