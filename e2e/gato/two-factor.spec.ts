import { randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../env";
import {
  clearMailbox,
  collectPolicyViolations,
  extractLink,
  getLastMail,
  LABELS,
  setNewPassword,
  signIn,
  t,
} from "../helpers";

const TESSA = {
  name: "Tessa Factor",
  email: `two-factor-${randomUUID().slice(0, 8)}@test.pl`,
  password: "TessaPassword123!",
};

const TEST_TIMEOUT_MS = 180_000;
const CODE_STEP_MS = 30_000;
const NEXT_CODE_TIMEOUT_MS = 40_000;
const MAIL_TIMEOUT_MS = 20_000;
const RATE_LIMITED_RETRY = {
  intervals: [1_000, 3_000, 5_000],
  timeout: 40_000,
};

const SIGN_IN_PAGE = /\/sign-in(\?.*)?$/;
const CODE_PAGE = /\/two-factor$/;
const CODE_PAGE_FOR_ACCOUNT = /\/two-factor\?next=%2Faccount$/;
const ACCOUNT_PAGE = /^https?:\/\/[^/?]+\/account$/;
const HOME_PAGE = /\/dashboard$/;
// WHY: zod calls new Function("") once per page to learn whether eval is allowed and catches the
// refusal; every page with a zod form reports it, with or without two-factor sign-in.
const ZOD_EVAL_PROBE = { effectiveDirective: "script-src", blockedURI: "eval" };
const BACKUP_CODE = /^[a-zA-Z0-9]{5}-[a-zA-Z0-9]{5}$/;

type NextCode = () => Promise<string>;

function currentStep(): number {
  return Math.floor(Date.now() / CODE_STEP_MS);
}

function authenticatorFor(shownKey: string): NextCode {
  const otp = createOTP(base32.decode(shownKey.replace(/\s/g, "")));
  let usedStep = -1;
  return async () => {
    await expect
      .poll(currentStep, {
        message: "the next 30-second step did not start",
        intervals: [500],
        timeout: NEXT_CODE_TIMEOUT_MS,
      })
      .toBeGreaterThan(usedStep);
    usedStep = currentStep();
    return otp.hotp(usedStep);
  };
}

function twoFactorSection(page: Page): Locator {
  return page.locator('[data-slot="card"]').filter({
    has: page.getByText(t("auth.two-factor-title"), { exact: true }),
  });
}

function button(scope: Page | Locator, key: string): Locator {
  return scope.getByRole("button", { name: t(key), exact: true });
}

function codesLeft(page: Page, remaining: number): Locator {
  return twoFactorSection(page).getByText(
    t("auth.two-factor-description-on", { remaining }),
    { exact: true },
  );
}

function factorOff(page: Page): Locator {
  return twoFactorSection(page).getByText(
    t("auth.two-factor-description-off"),
    { exact: true },
  );
}

async function openQrStep(page: Page): Promise<void> {
  const section = twoFactorSection(page);
  await expect(async () => {
    await page.goto("/account");
    await section
      .getByLabel(t("auth.two-factor-password-label"), { exact: true })
      .fill(TESSA.password);
    await button(section, "auth.two-factor-enable").click();
    await expect(
      section.getByRole("img", { name: t("auth.two-factor-qr-label") }),
    ).toBeVisible();
  }).toPass(RATE_LIMITED_RETRY);
}

async function finishQrStep(
  page: Page,
): Promise<{ nextCode: NextCode; backupCodes: string[] }> {
  const section = twoFactorSection(page);
  await expect(section.getByRole("listitem")).toHaveCount(0);
  const nextCode = authenticatorFor(await section.locator("code").innerText());

  await section
    .getByLabel(t("auth.two-factor-code-label"), { exact: true })
    .fill(await nextCode());
  await button(section, "auth.two-factor-confirm").click();
  await expect(section.getByRole("listitem")).toHaveCount(10);
  const backupCodes = await section.getByRole("listitem").allInnerTexts();
  await button(section, "auth.two-factor-backup-saved").click();
  await expect(codesLeft(page, 10)).toBeVisible();
  return { nextCode, backupCodes };
}

async function enterPassword(
  page: Page,
  path: string,
  destination: RegExp,
): Promise<void> {
  // WHY: sign-in is rate limited to 3 per 10 s per IP in production builds; retry until the
  // window passes.
  await expect(async () => {
    await page.goto(path);
    await page.getByLabel(LABELS.email).fill(TESSA.email);
    await page.locator("input#password").fill(TESSA.password);
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await page.waitForURL(destination, { timeout: 5_000 });
  }).toPass(RATE_LIMITED_RETRY);
}

async function signInWithAppCode(
  page: Page,
  nextCode: NextCode,
): Promise<void> {
  await enterPassword(page, "/sign-in?next=/account", CODE_PAGE_FOR_ACCOUNT);
  // WHY: the link gets the query only in the browser, so it shows that the form is hydrated.
  await expect(
    page.getByRole("link", { name: t("auth.forgot-password-back") }),
  ).toHaveAttribute("href", "/sign-in?next=%2Faccount");
  await page
    .getByLabel(t("auth.two-factor-code-label"), { exact: true })
    .fill(await nextCode());
  await button(page, "auth.two-factor-confirm").click();
  await expect(page).toHaveURL(ACCOUNT_PAGE, { timeout: 15_000 });
}

async function submitBackupCode(page: Page, code: string): Promise<void> {
  const field = page.getByLabel(t("auth.two-factor-backup-label"), {
    exact: true,
  });
  await expect(async () => {
    if (!(await field.isVisible())) {
      await button(page, "auth.two-factor-use-backup").click();
    }
    await expect(field).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await field.fill(code);
  await button(page, "auth.two-factor-confirm").click();
}

async function signOut(page: Page): Promise<void> {
  const logout = button(page, "sidebar.logout");
  await expect(async () => {
    if (!(await logout.isVisible())) {
      await page
        .locator('aside [data-slot="popover-trigger"]')
        .filter({ has: page.getByText(TESSA.name, { exact: true }) })
        .click();
    }
    await expect(logout).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await logout.click();
  await expect(page).toHaveURL(SIGN_IN_PAGE);
}

async function expectSignedOut(page: Page): Promise<void> {
  await page.goto("/account");
  await expect(page).toHaveURL(SIGN_IN_PAGE);
}

async function collectPolicyViolationsExceptZodProbe(
  page: Page,
): Promise<string[]> {
  const violations = collectPolicyViolations(page);
  await page.addInitScript((zodProbe) => {
    window.addEventListener("securitypolicyviolation", (event) => {
      if (
        event.effectiveDirective === zodProbe.effectiveDirective &&
        event.blockedURI === zodProbe.blockedURI
      ) {
        return;
      }
      console.error(
        `Content Security Policy event: ${event.effectiveDirective} ${event.blockedURI}`,
      );
    });
  }, ZOD_EVAL_PROBE);
  return violations;
}

test.describe("two-factor sign-in on the overlay build", () => {
  test.describe.configure({ mode: "serial", timeout: TEST_TIMEOUT_MS });

  let nextCode: NextCode;
  let backupCodes: string[];

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    const page = await browser.newPage();
    await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(LABELS.inviteName).fill(TESSA.name);
    await dialog.getByLabel(LABELS.inviteEmail).fill(TESSA.email);
    await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
    await expect(page.getByText(LABELS.invited)).toBeVisible();

    const invitation = await getLastMail(TESSA.email);
    await page.context().clearCookies();
    await setNewPassword(
      page,
      extractLink(invitation, "/api/auth/reset-password/"),
      TESSA.password,
    );
    await page.close();
  });

  test("turning the factor on gives ten backup codes, and the next sign-in asks for a code and then opens the requested page", async ({
    page,
  }) => {
    await signIn(page, TESSA.email, TESSA.password);
    await openQrStep(page);
    ({ nextCode, backupCodes } = await finishQrStep(page));
    expect(new Set(backupCodes).size).toBe(10);
    for (const code of backupCodes) {
      expect(code).toMatch(BACKUP_CODE);
    }

    await signOut(page);
    await signInWithAppCode(page, nextCode);

    await expect(codesLeft(page, 10)).toBeVisible();
  });

  test("the password alone opens no page, a backup code signs in once and the account page and the mail say nine are left", async ({
    page,
  }) => {
    await clearMailbox();
    await enterPassword(page, "/sign-in", CODE_PAGE);
    await expectSignedOut(page);

    await page.goto("/two-factor");
    await submitBackupCode(page, backupCodes[0]);
    await expect(page).toHaveURL(HOME_PAGE, { timeout: 15_000 });

    await expect
      .poll(
        async () => (await getLastMail(TESSA.email)).Text.replace(/\s+/g, " "),
        { timeout: MAIL_TIMEOUT_MS },
      )
      .toContain(
        t("auth.emails.two-factor-changed.backup-code-used", { remaining: 9 }),
      );
    await page.goto("/account");
    await expect(codesLeft(page, 9)).toBeVisible();

    await signOut(page);
    await enterPassword(page, "/sign-in", CODE_PAGE);
    await submitBackupCode(page, backupCodes[0]);
    await expect(
      page.getByText(t("auth.error-two-factor-backup-code"), { exact: true }),
    ).toBeVisible();
    await expectSignedOut(page);
  });

  test("a magic link neither signs in nor is used up, on its page and when verified directly, and the password with a code still works", async ({
    page,
  }) => {
    await clearMailbox();
    await page.goto("/sign-in");
    await page.getByLabel(LABELS.email).fill(TESSA.email);
    await button(page, "auth.magic-link-submit").click();
    await expect(
      page.getByText(
        t("auth.magic-link-sent", { email: TESSA.email, minutes: 15 }),
      ),
    ).toBeVisible();
    await expect
      .poll(async () => (await getLastMail(TESSA.email)).Subject, {
        timeout: MAIL_TIMEOUT_MS,
      })
      .toBe(t("auth.emails.magic-link.subject"));
    const link = extractLink(
      await getLastMail(TESSA.email),
      "/magic-link?token=",
    );
    const refusal = page.getByText(t("auth.error-second-factor"), {
      exact: true,
    });
    const continueButton = page.getByRole("button", {
      name: t("auth.magic-link-continue", { email: TESSA.email }),
    });

    await page.goto(link);
    await expect(refusal).toBeVisible();
    await expect(continueButton).toHaveCount(0);

    const verifyQuery = new URLSearchParams({
      token: new URL(link).searchParams.get("token") ?? "",
      callbackURL: "/account",
      errorCallbackURL: "/sign-in?method=magic-link",
    });
    await page.evaluate(
      (url) => window.location.assign(url),
      `/api/auth/magic-link/verify?${verifyQuery.toString()}`,
    );
    await expect(page).toHaveURL(
      /\/sign-in\?method=magic-link&error=SECOND_FACTOR_REQUIRED$/,
    );
    await expect(refusal).toBeVisible();
    await expectSignedOut(page);

    await page.goto(link);
    await expect(refusal).toBeVisible();
    await expect(continueButton).toHaveCount(0);

    await signInWithAppCode(page, nextCode);
  });

  test("an admin reset ends the open session, and the password alone signs in", async ({
    page,
    browser,
  }) => {
    await enterPassword(page, "/sign-in", CODE_PAGE);
    await submitBackupCode(page, backupCodes[1]);
    await expect(page).toHaveURL(HOME_PAGE, { timeout: 15_000 });
    await page.goto("/account");
    await expect(codesLeft(page, 8)).toBeVisible();

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signIn(adminPage, E2E_ADMIN.email, E2E_ADMIN.password);
    await adminPage.goto("/users");
    await adminPage
      .getByRole("row")
      .filter({ hasText: TESSA.email })
      .getByRole("button", {
        name: t("users.action-menu", { name: TESSA.name }),
      })
      .click();
    await adminPage
      .getByRole("menuitem", { name: t("users.action-reset-two-factor") })
      .click();
    const dialog = adminPage.getByRole("alertdialog");
    await expect(
      dialog.getByText(t("users.reset-two-factor-hint"), { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(TESSA.email, { exact: true })).toBeVisible();
    await button(dialog, "users.confirm-action").click();
    await expect(
      adminPage.getByText(t("users.toast-two-factor-reset"), { exact: true }),
    ).toBeVisible();
    await adminContext.close();

    await page.reload();
    await expect(page).toHaveURL(SIGN_IN_PAGE);
    await enterPassword(page, "/sign-in", HOME_PAGE);
    await page.goto("/account");
    await expect(factorOff(page)).toBeVisible();
  });

  test("after the factor is turned on again and then off, the password alone opens the requested page", async ({
    page,
  }) => {
    await signIn(page, TESSA.email, TESSA.password);
    await openQrStep(page);
    await finishQrStep(page);

    const section = twoFactorSection(page);
    await button(section, "auth.two-factor-disable").click();
    await section
      .getByLabel(t("auth.two-factor-password-label"), { exact: true })
      .fill(TESSA.password);
    await button(section, "auth.two-factor-disable").click();
    await expect(factorOff(page)).toBeVisible();

    await signOut(page);
    await enterPassword(page, "/sign-in?next=/account", ACCOUNT_PAGE);
    await expect(factorOff(page)).toBeVisible();
  });

  test("the QR step and both views of the code page break no content security policy", async ({
    page,
  }) => {
    const violations = await collectPolicyViolationsExceptZodProbe(page);
    await signIn(page, TESSA.email, TESSA.password);
    await openQrStep(page);
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);

    const enrolment = await finishQrStep(page);
    await signOut(page);
    await enterPassword(page, "/sign-in", CODE_PAGE);
    const response = await page.reload();
    expect(response?.headers()["content-security-policy"]).toContain(
      "'strict-dynamic'",
    );
    await page.waitForLoadState("networkidle");
    await submitBackupCode(page, enrolment.backupCodes[0]);
    await expect(page).toHaveURL(HOME_PAGE, { timeout: 15_000 });
    expect(violations).toEqual([]);

    await page.evaluate(() => {
      const blocked = document.createElement("button");
      blocked.setAttribute("onclick", "window.name = 'inline';");
      document.body.append(blocked);
      blocked.click();
    });
    await expect
      .poll(() =>
        violations.some((entry) =>
          entry.includes(
            "Content Security Policy event: script-src-attr inline",
          ),
        ),
      )
      .toBe(true);
  });
});
