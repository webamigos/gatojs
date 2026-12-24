import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { defaultLocale } from "@/i18n/config";
import { E2E_ADMIN, E2E_DATABASE_URL } from "./env";
import {
  clearMailbox,
  en,
  ENGLISH_CONFIGURED,
  extractLink,
  getLastMail,
  LABELS,
  localePrefix,
  setNewPassword,
  signIn,
  signInThroughApi,
  signUp,
  t,
  text,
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

function firstSentence(message: string): string {
  return message.split(".")[0];
}

const SIGN_IN_WINDOW_MS = 10_500;

function isProject(name: string): boolean {
  return test.info().project.name === name;
}

async function withDb<T>(run: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    return await run(db);
  } finally {
    await db.end();
  }
}

async function deleteUserAndOwnedOrganizations(email: string): Promise<void> {
  await withDb(async (db) => {
    await db.query(
      `delete from organizations where id in (
         select m.organization_id from members m join users u on u.id = m.user_id
         where u.email = $1 and m.role = 'owner')`,
      [email],
    );
    await db.query(`delete from users where email = $1`, [email]);
  });
}

async function userIdOf(email: string): Promise<string> {
  const { rows } = await withDb((db) =>
    db.query<{ id: string }>(`select id from users where email = $1`, [email]),
  );
  expect(rows).toHaveLength(1);
  return rows[0].id;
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

function suspendLabels(locale: string) {
  return {
    menu: text(locale, "users.action-menu", { name: ANN.name }),
    item: text(locale, "users.action-suspend"),
    reason: text(locale, "users.suspend-reason-label"),
    sevenDays: text(locale, "users.duration-7d"),
    submit: text(locale, "users.suspend-submit"),
  };
}

const DEFAULT_SUSPEND = suspendLabels(defaultLocale);

test.describe.configure({ mode: "serial" });

test.describe("user suspension: MULTI_ORG=false", () => {
  test.beforeEach(() => {
    test.skip(!isProject("core-auth"), "core-auth project only");
    test.setTimeout(120_000);
  });

  // WHY: a retry runs the whole file again; a new Ann has a new id, so the audit rows
  // of the failed attempt are not counted.
  test.beforeAll(async () => {
    if (isProject("core-auth")) {
      await deleteUserAndOwnedOrganizations(ANN.email);
    }
  });

  test("1: the admin invites Ann and she sets a password", async ({
    page,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(LABELS.inviteName).fill(ANN.name);
    await dialog.getByLabel(LABELS.inviteEmail).fill(ANN.email);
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
    await suspendAnn(page, DEFAULT_SUSPEND);

    await expect(page.getByText(t("users.toast-suspended"))).toBeVisible();
    await expect(
      annRow(page).getByText(t("users.status-suspended")),
    ).toBeVisible();
    await expect(
      annRow(page).getByRole("button", {
        name: t("users.action-impersonate"),
      }),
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
    await expect(page.getByText(t("auth.error-suspended"))).toBeVisible();

    await pauseForSignInWindow(page);
    await page.reload();
    await page.getByLabel(LABELS.email).fill(ANN.email);
    await page.locator("input#password").fill("WrongPassword999!");
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await expect(page.getByText(t("auth.error-sign-in"))).toBeVisible();
    await expect(
      page.getByText(firstSentence(t("auth.error-suspended"))),
    ).toHaveCount(0);
  });

  test("4: the admin restores Ann, the badge shows Aktywne and Ann lands on the dashboard", async ({
    page,
    baseURL,
  }) => {
    await adminOpens(page, baseURL!, "/users");
    await openMenuItem(
      page,
      t("users.action-menu", { name: ANN.name }),
      t("users.action-unsuspend"),
    );
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: t("users.confirm-action") })
      .click();
    await expect(page.getByText(t("users.toast-unsuspended"))).toBeVisible();
    await expect(
      annRow(page).getByText(t("users.status-active")),
    ).toBeVisible();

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
    await openMenuItem(
      page,
      t("users.action-menu", { name: ANN.name }),
      t("users.action-send-reset"),
    );
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: t("users.confirm-action") })
      .click();
    await expect(page.getByText(t("users.toast-reset-sent"))).toBeVisible();

    const mail = await getLastMail(ANN.email);
    expect(extractLink(mail, "/reset-password/")).toContain("/reset-password/");
  });

  test("6: the audit log lists one suspension and one restoration of Ann", async ({
    page,
    baseURL,
  }) => {
    test.skip(!auditLogsInstalled, "the audit-logs module is not installed");
    const annId = await userIdOf(ANN.email);
    await adminOpens(page, baseURL!, `/audit-log?entityId=${annId}`);
    const rows = page
      .getByRole("table")
      .getByRole("row")
      .filter({ hasText: annId });
    await expect(
      rows.filter({ hasText: t("audit-logs.action-user-suspended") }),
    ).toHaveCount(1);
    await expect(
      rows.filter({ hasText: t("audit-logs.action-user-unsuspended") }),
    ).toHaveCount(1);
  });

  test("8: a stale row gets the translated already-suspended message in pl and en, and the sign-in message follows the locale", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.skip(!ENGLISH_CONFIGURED, "en is not configured");
    const enPrefix = localePrefix("en");
    await adminOpens(page, baseURL!, "/users");
    await expect(
      annRow(page).getByText(t("users.status-active")),
    ).toBeVisible();

    const cookies = await page.context().cookies();
    const staleEnContext = await browser.newContext({ locale: defaultLocale });
    await staleEnContext.addCookies(cookies);
    const staleEn = await staleEnContext.newPage();
    await staleEn.goto(`${baseURL}${enPrefix}/users`);
    await expect(
      annRow(staleEn).getByText(en("users.status-active")),
    ).toBeVisible();

    const freshContext = await browser.newContext({ locale: defaultLocale });
    await freshContext.addCookies(cookies);
    const fresh = await freshContext.newPage();
    await fresh.goto(`${baseURL}/users`);
    await suspendAnn(fresh, DEFAULT_SUSPEND);
    await expect(fresh.getByText(t("users.toast-suspended"))).toBeVisible();
    await freshContext.close();

    await suspendAnn(page, DEFAULT_SUSPEND);
    await expect(
      page.getByText(t("users.errors.already-suspended")),
    ).toBeVisible();

    await suspendAnn(staleEn, suspendLabels("en"));
    await expect(
      staleEn.getByText(en("users.errors.already-suspended")),
    ).toBeVisible();
    await staleEnContext.close();

    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await page.goto(`${enPrefix}/sign-in`);
    await page.getByLabel(en("auth.email")).fill(ANN.email);
    await page.locator("input#password").fill(ANN.password);
    await page.getByRole("button", { name: en("auth.sign-in-submit") }).click();
    await expect(page.getByText(en("auth.error-suspended"))).toBeVisible();
  });
});

test.describe("user suspension: MULTI_ORG=true", () => {
  test.beforeEach(() => {
    test.skip(!isProject("multi-org"), "multi-org project only");
    test.setTimeout(120_000);
  });

  test.beforeAll(async () => {
    if (isProject("multi-org")) {
      await deleteUserAndOwnedOrganizations(OLGA.email);
      await deleteUserAndOwnedOrganizations(CARL.email);
    }
  });

  test("7: an organization owner sees Zawieszony for a suspended member and no reason text", async ({
    page,
  }) => {
    await pauseForSignInWindow(page);
    await signUp(page, CARL);
    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await signUp(page, OLGA);
    await page.context().clearCookies();
    await pauseForSignInWindow(page);
    await signIn(page, OLGA.email, OLGA.password);

    const carlId = await userIdOf(CARL.email);
    await withDb(async (db) => {
      const org = await db.query<{ organization_id: string }>(
        `select m.organization_id from members m join users u on u.id = m.user_id where u.email = $1`,
        [OLGA.email],
      );
      await db.query(
        `insert into members (id, organization_id, user_id, role, created_at) values ($1, $2, $3, 'member', now())`,
        [randomUUID(), org.rows[0].organization_id, carlId],
      );
      await db.query(
        `update users set banned = true, ban_reason = 'secret-reason' where id = $1`,
        [carlId],
      );
    });

    await page.goto("/users");
    const carlRow = page.getByRole("row").filter({ hasText: CARL.email });
    // WHY: the row holds one badge under the name and one in the status column; the
    // window width shows only one of them.
    await expect(
      carlRow
        .getByText(t("organizations.member-suspended"))
        .filter({ visible: true }),
    ).toHaveCount(1);
    await expect(page.getByText("secret-reason")).toHaveCount(0);
  });
});
