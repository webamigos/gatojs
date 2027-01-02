import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectDevtoolsAbsentFromBuild } from "./devtools-absence";
import { E2E_ADMIN } from "./env";
import {
  en,
  ENGLISH_CONFIGURED,
  escapeRegExp,
  extractLink,
  getLastMail,
  LABELS,
  localePrefix,
  setNewPassword,
  signIn,
  signInThroughApi,
  t,
} from "./helpers";

const auditLogsInstalled = existsSync(
  path.resolve(process.cwd(), "src/features/audit-logs"),
);

const EN_PREFIX = localePrefix("en");

const JAN = {
  name: "John Tester",
  email: "jan@test.pl",
  password: "JanPassword123!",
  newPassword: "JanNewPassword456!",
};

// WHY: the welcome text gives way to sections of modules, so the page is known by its heading and
// the person by the name in the sidebar.
async function expectDashboardOf(page: Page, name: string): Promise<void> {
  await expect(
    page.getByRole("heading", { name: t("dashboard.title"), exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(name, { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("core: AUTH_PUBLIC_SIGNUP=false, MULTI_ORG=false", () => {
  test("the admin invites John, John sets a password and signs in", async ({
    page,
  }) => {
    await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);

    await page.goto("/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(LABELS.inviteName).fill(JAN.name);
    await dialog.getByLabel(LABELS.inviteEmail).fill(JAN.email);
    await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
    await expect(page.getByText(LABELS.invited)).toBeVisible();
    await expect(page.getByRole("cell", { name: JAN.email })).toBeVisible();

    if (auditLogsInstalled) {
      await page.goto("/audit-log");
      const auditRows = page.getByRole("table").getByRole("row");
      await expect(
        auditRows.filter({ hasText: t("audit-logs.action-member-invited") }),
      ).toHaveCount(1);
      await expect(
        auditRows.filter({
          hasText: t("audit-logs.action-invitation-accepted"),
        }),
      ).toHaveCount(0);
    }

    const mail = await getLastMail(JAN.email);
    const link = extractLink(mail, "/api/auth/reset-password/");
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page).toHaveURL(/\/set-password\?token=/);
    await setNewPassword(page, page.url(), JAN.password);

    await signIn(page, JAN.email, JAN.password);
    await expectDashboardOf(page, JAN.name);

    const usersResponse = await page.goto("/users");
    expect(usersResponse?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: t("common.notFound.title") }),
    ).toBeVisible();
  });

  test("sign-up without an invitation returns 403", async ({
    request,
    baseURL,
  }) => {
    const response = await request.post("/api/auth/sign-up/email", {
      headers: { Origin: baseURL! },
      data: {
        name: "Intruz",
        email: "intruz@test.pl",
        password: "IntruzPassword123!",
      },
    });
    expect(response.status()).toBe(403);
  });

  test("password reset through forgot-password", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByLabel(LABELS.email).fill(JAN.email);
    await page.getByRole("button", { name: LABELS.sendLink }).click();
    await expect(
      page.getByText(t("auth.forgot-password-sent", { email: JAN.email })),
    ).toBeVisible();

    await expect
      .poll(async () => (await getLastMail(JAN.email)).Subject)
      .toBe(t("auth.emails.password-reset.subject"));
    const mail = await getLastMail(JAN.email);
    await setNewPassword(
      page,
      extractLink(mail, "/api/auth/reset-password/"),
      JAN.newPassword,
    );
    await expect(page).toHaveURL(/\/sign-in$/);

    await signIn(page, JAN.email, JAN.newPassword);
    await expectDashboardOf(page, JAN.name);
  });

  test("with magic link off the sign-in card has no sign-in link button", async ({
    page,
  }) => {
    test.skip(
      process.env.E2E_SERVER_ENTRY !== undefined,
      "the overlay build turns magic link on",
    );
    await page.context().clearCookies();
    await page.goto("/sign-in");

    await expect(
      page.getByRole("button", { name: LABELS.signInSubmit }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: t("auth.magic-link-submit") }),
    ).toHaveCount(0);
  });

  test("with two-factor sign-in off the account page has no section and /two-factor is not found", async ({
    page,
    baseURL,
  }) => {
    test.skip(
      process.env.E2E_SERVER_ENTRY !== undefined,
      "the overlay build turns two-factor sign-in on",
    );
    await page.context().clearCookies();
    const response = await page.goto("/two-factor");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: t("common.notFound.title") }),
    ).toBeVisible();

    await signInThroughApi(page, baseURL!, JAN.email, JAN.newPassword);
    await page.goto("/account");
    await expect(
      page.getByText(t("auth.change-password-title"), { exact: true }).first(),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByText(t("auth.two-factor-title"), { exact: true }),
    ).toHaveCount(0);
  });

  test("an unknown path shows the localized 404 page with a link home", async ({
    page,
  }) => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: t("common.notFound.title") }),
    ).toBeVisible();
    await expect(
      page.getByText(t("common.notFound.description")),
    ).toBeVisible();
    const home = page.getByRole("link", {
      name: t("common.notFound.backHome"),
    });
    await expect(home).toHaveAttribute("href", "/");
    await expect(page.getByText("This page could not be found.")).toHaveCount(
      0,
    );
  });

  test("an unknown path under /en shows the English 404 page with a link home", async ({
    page,
  }) => {
    test.skip(!ENGLISH_CONFIGURED, "en is not configured");
    const response = await page.goto(`${EN_PREFIX}/does-not-exist`);
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: en("common.notFound.title") }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: en("common.notFound.backHome") }),
    ).toHaveAttribute("href", EN_PREFIX || "/");
  });

  test("the 404 link home leads a signed-out user to the sign-in page", async ({
    page,
  }) => {
    await page.context().clearCookies();
    await page.goto("/does-not-exist");
    await page
      .getByRole("link", { name: t("common.notFound.backHome") })
      .click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page).not.toHaveURL(/\/en\//);
    await expect(
      page.getByRole("button", { name: LABELS.signInSubmit }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: t("common.notFound.title") }),
    ).toHaveCount(0);
  });

  test("/en sends a signed-out user to the English sign-in page", async ({
    page,
  }) => {
    test.skip(!ENGLISH_CONFIGURED, "en is not configured");
    await page.context().clearCookies();
    const response = await page.goto(EN_PREFIX || "/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(
      new RegExp(`${escapeRegExp(EN_PREFIX)}/sign-in$`),
    );
    await expect(
      page.getByRole("button", {
        name: en("auth.sign-in-submit"),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: en("common.notFound.title") }),
    ).toHaveCount(0);
  });

  test("the owner sets the organization timezone on /organization and the audit log records it", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/dashboard");

    await page
      .getByRole("link", { name: t("organizations.nav-settings") })
      .click();
    await expect(page).toHaveURL(/\/organization$/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: t("organizations.settings-title"),
      }),
    ).toBeVisible();

    const timezone = page.getByRole("combobox", {
      name: t("organizations.timezone-label"),
    });
    await timezone.focus();
    await page.keyboard.type("europe/wars");
    await expect(page.getByRole("option")).toHaveText([/Europe\/Warsaw$/]);
    await page.keyboard.press("Enter");
    await expect(timezone).toHaveValue(/Europe\/Warsaw$/);
    await expect(timezone).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: t("organizations.timezone-save") }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(t("organizations.toast-timezone-saved")),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByRole("combobox").first()).toHaveValue(
      /Europe\/Warsaw$/,
    );

    if (auditLogsInstalled) {
      await page.goto("/audit-log");
      await expect(
        page
          .getByRole("table")
          .getByRole("row")
          .filter({
            hasText: t("audit-logs.action-organization-timezone-changed"),
          }),
      ).toHaveCount(1);
    }
  });

  test("the audit log is filtered by a user found with the keyboard, also after a reload", async ({
    page,
    baseURL,
  }) => {
    test.skip(!auditLogsInstalled, "the audit log is not installed");
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/audit-log");

    const actor = page.getByRole("combobox", {
      name: t("audit-logs.filter-user"),
    });
    await expect(page.locator("time").first()).not.toBeEmpty();
    let actorFocused = false;
    for (let presses = 0; presses < 40 && !actorFocused; presses += 1) {
      await page.keyboard.press("Tab");
      actorFocused = await actor.evaluate(
        (input) => input === document.activeElement,
      );
    }
    expect(
      actorFocused,
      "40 presses of Tab did not reach the Actor field",
    ).toBe(true);
    await page.keyboard.type("Adm");
    await expect(page.getByText(t("common.select-searching"))).toBeHidden();
    await expect(page.getByRole("option")).toHaveText(["Admin"]);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/[?&]userId=[0-9a-f-]{36}(&|$)/);
    await expect(actor).toHaveValue("Admin");
    await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();

    await page.reload();
    await expect(actor).toHaveValue("Admin");
    await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();
  });

  test("the audit log is filtered by a typed first day, also after a reload", async ({
    page,
    baseURL,
  }) => {
    test.skip(!auditLogsInstalled, "the audit log is not installed");
    const newYearInAnyLocale = /^(01\D01\D2026|2026\D01\D01)$/;
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/audit-log");
    await expect(page.locator("time").first()).not.toBeEmpty();
    const firstDay = page.getByRole("textbox", {
      name: t("common.day-from"),
      exact: true,
    });

    await firstDay.fill("2026-01-01");
    await firstDay.press("Enter");

    await expect(page).toHaveURL(/[?&]from=2026-01-01(&|$)/);
    await expect(firstDay).toHaveValue(newYearInAnyLocale);
    await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/[?&]from=2026-01-01(&|$)/);
    await expect(firstDay).toHaveValue(newYearInAnyLocale);
    await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();
  });

  test("a member has no organization settings link and /organization is not found", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, JAN.email, JAN.newPassword);
    await page.goto("/dashboard");
    await expectDashboardOf(page, JAN.name);

    await expect(
      page.getByRole("link", { name: t("organizations.nav-settings") }),
    ).toHaveCount(0);
    await expect(page.locator('a[href$="/organization"]')).toHaveCount(0);

    const response = await page.goto("/organization");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: t("common.notFound.title") }),
    ).toBeVisible();
  });

  test("the dev console is absent from the production build even with GATO_DEVTOOLS=true", async ({
    page,
    baseURL,
  }) => {
    await expectDevtoolsAbsentFromBuild(page, baseURL!);
  });
});
