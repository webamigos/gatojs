import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_ADMIN, E2E_DATABASE_URL } from "./env";
import {
  clearMailbox,
  extractLink,
  getLastMail,
  LABELS,
  setNewPassword,
  signIn,
  signInThroughApi,
  signUp,
} from "./helpers";

const auditLogsInstalled = existsSync(
  path.resolve(process.cwd(), "src/features/audit-logs"),
);

const ANN = {
  name: "Ann Suspendable",
  email: "ann@example.com",
  password: "AnnPassword123!",
};
const OLGA = {
  name: "Olga",
  email: "olga-owner@test.pl",
  password: "OlgaPassword123!",
};
const CARL = {
  name: "Carl",
  email: "carl-member@test.pl",
  password: "CarlPassword123!",
};

const SIGN_IN_WINDOW_MS = 10_500;

function isProject(name: string): boolean {
  return test.info().project.name === name;
}

async function pauseForSignInWindow(page: Page): Promise<void> {
  await page.waitForTimeout(SIGN_IN_WINDOW_MS);
}

async function adminOpens(page: Page, baseURL: string, url: string) {
  await signInThroughApi(page, baseURL, E2E_ADMIN.email, E2E_ADMIN.password);
  await page.goto(url);
}

function annRow(page: Page) {
  return page.getByRole("row").filter({ hasText: ANN.email });
}

async function openMenuItem(page: Page, menu: string, item: string) {
  await annRow(page).getByRole("button", { name: menu }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

async function suspendAnn(
  page: Page,
  labels: {
    menu: string;
    item: string;
    reason: string;
    sevenDays: string;
    submit: string;
  },
) {
  await openMenuItem(page, labels.menu, labels.item);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(labels.reason).fill("spam");
  await dialog.locator("#suspend-duration").click();
  await page.getByRole("option", { name: labels.sevenDays }).click();
  await dialog
    .getByRole("button", { name: labels.submit, exact: true })
    .click();
}

const PL_SUSPEND = {
  menu: "Akcje konta",
  item: "Zawieś konto",
  reason: "Powód",
  sevenDays: "7 dni",
  submit: "Zawieś konto",
};
const EN_SUSPEND = {
  menu: "Account actions",
  item: "Suspend account",
  reason: "Reason",
  sevenDays: "7 days",
  submit: "Suspend account",
};

test.describe.configure({ mode: "serial" });

test.describe("user suspension: MULTI_ORG=false", () => {
  test.beforeEach(() => {
    test.skip(!isProject("core-auth"), "core-auth project only");
    test.setTimeout(120_000);
  });

  test("1: the admin invites Ann and she sets a password", async ({
    page,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Imię i nazwisko").fill(ANN.name);
    await dialog.getByLabel("Email").fill(ANN.email);
    await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
    await expect(page.getByText(LABELS.invited)).toBeVisible();

    const mail = await getLastMail(ANN.email);
    const link = extractLink(mail, "/api/auth/reset-password/");
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page).toHaveURL(/\/set-password\?token=/);
    await setNewPassword(page, page.url(), ANN.password);
  });

  test("2: the admin suspends Ann for 7 days, the badge shows Zawieszone and Zaloguj jako is gone", async ({
    page,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await expect(
      annRow(page).getByRole("button", { name: "Zaloguj jako" }),
    ).toBeVisible();

    await suspendAnn(page, PL_SUSPEND);

    await expect(page.getByText("Konto zostało zawieszone")).toBeVisible();
    await expect(annRow(page).getByText("Zawieszone")).toBeVisible();
    await expect(
      annRow(page).getByRole("button", { name: "Zaloguj jako" }),
    ).toHaveCount(0);
  });

  test("3: suspended Ann sees the suspension message with the right password and the generic one with a wrong password", async ({
    page,
  }) => {
    await pauseForSignInWindow(page);
    await page.goto("/sign-in");
    await page.getByLabel(LABELS.email).fill(ANN.email);
    await page.locator("input#password").fill(ANN.password);
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await expect(
      page.getByText(
        "Twoje konto jest zawieszone. Skontaktuj się z administratorem.",
      ),
    ).toBeVisible();

    await pauseForSignInWindow(page);
    await page.reload();
    await page.getByLabel(LABELS.email).fill(ANN.email);
    await page.locator("input#password").fill("WrongPassword999!");
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await expect(page.getByText("Nie udało się zalogować")).toBeVisible();
    await expect(page.getByText("Twoje konto jest zawieszone")).toHaveCount(0);
  });

  test("4: the admin restores Ann, the badge shows Aktywne and Ann lands on the dashboard", async ({
    page,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await openMenuItem(page, "Akcje konta", "Przywróć dostęp");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Potwierdź" })
      .click();
    await expect(page.getByText("Dostęp został przywrócony")).toBeVisible();
    await expect(annRow(page).getByText("Aktywne")).toBeVisible();

    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await signIn(page, ANN.email, ANN.password);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("5: the admin sends Ann a reset link and the mail contains /reset-password/", async ({
    page,
    baseURL,
  }) => {
    await clearMailbox();
    await adminOpens(page, baseURL!, "/users");
    await openMenuItem(page, "Akcje konta", "Wyślij link do resetu hasła");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Potwierdź" })
      .click();
    await expect(
      page.getByText("Link do resetu hasła został wysłany"),
    ).toBeVisible();

    const mail = await getLastMail(ANN.email);
    expect(extractLink(mail, "/reset-password/")).toContain("/reset-password/");
  });

  test("6: the audit log lists the suspension and the restoration", async ({
    page,
    baseURL,
  }) => {
    test.skip(!auditLogsInstalled, "the audit-logs module is not installed");
    await adminOpens(page, baseURL!, "/audit-log");
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows.filter({ hasText: "Konto zawieszone" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Konto odwieszone" })).toHaveCount(1);
  });

  test("8: a stale row gets the translated already-suspended message in pl and en, and the sign-in message follows the locale", async ({
    page,
    browser,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await expect(annRow(page).getByText("Aktywne")).toBeVisible();

    const cookies = await page.context().cookies();
    const staleEnContext = await browser.newContext({ locale: "pl" });
    await staleEnContext.addCookies(cookies);
    const staleEn = await staleEnContext.newPage();
    await staleEn.goto(`${baseURL}/en/users`);
    await expect(annRow(staleEn).getByText("Active")).toBeVisible();

    const freshContext = await browser.newContext({ locale: "pl" });
    await freshContext.addCookies(cookies);
    const fresh = await freshContext.newPage();
    await fresh.goto(`${baseURL}/users`);
    await suspendAnn(fresh, PL_SUSPEND);
    await expect(fresh.getByText("Konto zostało zawieszone")).toBeVisible();
    await freshContext.close();

    await suspendAnn(page, PL_SUSPEND);
    await expect(page.getByText("Konto jest już zawieszone")).toBeVisible();

    await suspendAnn(staleEn, EN_SUSPEND);
    await expect(
      staleEn.getByText("The account is already suspended"),
    ).toBeVisible();
    await staleEnContext.close();

    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await page.goto("/en/sign-in");
    await page.getByLabel("Email").fill(ANN.email);
    await page.locator("input#password").fill(ANN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByText("Your account is suspended. Contact an administrator."),
    ).toBeVisible();
  });
});

test.describe("user suspension: MULTI_ORG=true", () => {
  test.beforeEach(() => {
    test.skip(!isProject("multi-org"), "multi-org project only");
    test.setTimeout(120_000);
  });

  test("7: an organization owner sees Zawieszony for a suspended member and no reason text", async ({
    page,
  }) => {
    await signUp(page, CARL);
    await page.context().clearCookies();
    await signUp(page, OLGA);
    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await signIn(page, OLGA.email, OLGA.password);

    const db = new Client({ connectionString: E2E_DATABASE_URL });
    await db.connect();
    try {
      const org = await db.query<{ organization_id: string }>(
        `select m.organization_id from members m join users u on u.id = m.user_id where u.email = $1`,
        [OLGA.email],
      );
      const carl = await db.query<{ id: string }>(
        `select id from users where email = $1`,
        [CARL.email],
      );
      await db.query(
        `insert into members (id, organization_id, user_id, role, created_at) values ($1, $2, $3, 'member', now())`,
        [randomUUID(), org.rows[0].organization_id, carl.rows[0].id],
      );
      await db.query(
        `update users set banned = true, ban_reason = 'secret-reason' where id = $1`,
        [carl.rows[0].id],
      );
    } finally {
      await db.end();
    }

    await page.goto("/users");
    const carlRow = page.getByRole("listitem").filter({ hasText: CARL.email });
    await expect(carlRow.getByText("Zawieszony")).toBeVisible();
    await expect(page.getByText("secret-reason")).toHaveCount(0);
  });
});
