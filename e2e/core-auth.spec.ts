import { expect, test } from "@playwright/test";
import { expectDevtoolsAbsentFromBuild } from "./devtools-absence";
import organizationsPl from "../src/features/organizations/i18n/pl.json";
import { E2E_ADMIN } from "./env";
import {
  extractLink,
  getLastMail,
  LABELS,
  setNewPassword,
  signIn,
  signInThroughApi,
} from "./helpers";

const JAN = {
  name: "Jan Testowy",
  email: "jan@test.pl",
  password: "JanPassword123!",
  newPassword: "JanNewPassword456!",
};

test.describe.configure({ mode: "serial" });

test.describe("rdzeń: AUTH_PUBLIC_SIGNUP=false, MULTI_ORG=false", () => {
  test("admin zaprasza Jana, Jan ustawia hasło i loguje się", async ({
    page,
  }) => {
    await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);

    await page.goto("/users");
    await page.getByRole("button", { name: LABELS.inviteUser }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Imię i nazwisko").fill(JAN.name);
    await dialog.getByLabel("Email").fill(JAN.email);
    await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
    await expect(page.getByText(LABELS.invited)).toBeVisible();
    await expect(page.getByRole("cell", { name: JAN.email })).toBeVisible();

    await page.goto("/audit-log");
    const auditRows = page.getByRole("table").getByRole("row");
    await expect(
      auditRows.filter({ hasText: "Zaproszenie członka" }),
    ).toHaveCount(1);
    await expect(
      auditRows.filter({ hasText: "Przyjęcie zaproszenia" }),
    ).toHaveCount(0);

    const mail = await getLastMail(JAN.email);
    const link = extractLink(mail, "/api/auth/reset-password/");
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page).toHaveURL(/\/set-password\?token=/);
    await setNewPassword(page, page.url(), JAN.password);

    await signIn(page, JAN.email, JAN.password);
    await expect(page.getByText(`Witaj, ${JAN.name}`)).toBeVisible();

    const usersResponse = await page.goto("/users");
    expect(usersResponse?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Nie znaleziono strony" }),
    ).toBeVisible();
  });

  test("rejestracja bez zaproszenia zwraca 403", async ({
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

  test("reset hasła przez forgot-password", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByLabel(LABELS.email).fill(JAN.email);
    await page.getByRole("button", { name: LABELS.sendLink }).click();
    await expect(page.getByText("Jeśli konto istnieje")).toBeVisible();

    await expect
      .poll(async () => (await getLastMail(JAN.email)).Subject)
      .toBe("Zresetuj hasło");
    const mail = await getLastMail(JAN.email);
    await setNewPassword(
      page,
      extractLink(mail, "/api/auth/reset-password/"),
      JAN.newPassword,
    );
    await expect(page).toHaveURL(/\/sign-in$/);

    await signIn(page, JAN.email, JAN.newPassword);
    await expect(page.getByText(`Witaj, ${JAN.name}`)).toBeVisible();
  });

  test("an unknown path shows the localized 404 page with a link home", async ({
    page,
  }) => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Nie znaleziono strony" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Strona, której szukasz, nie istnieje albo została przeniesiona.",
      ),
    ).toBeVisible();
    const home = page.getByRole("link", { name: "Wróć na stronę główną" });
    await expect(home).toHaveAttribute("href", "/");
    await expect(page.getByText("This page could not be found.")).toHaveCount(
      0,
    );
  });

  test("an unknown path under /en shows the English 404 page with a link home", async ({
    page,
  }) => {
    const response = await page.goto("/en/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to the home page" }),
    ).toHaveAttribute("href", "/en");
  });

  test("the 404 link home leads a signed-out user to the sign-in page", async ({
    page,
  }) => {
    await page.context().clearCookies();
    await page.goto("/does-not-exist");
    await page.getByRole("link", { name: "Wróć na stronę główną" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page).not.toHaveURL(/\/en\//);
    await expect(
      page.getByRole("button", { name: LABELS.signInSubmit }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Nie znaleziono strony" }),
    ).toHaveCount(0);
  });

  test("/en sends a signed-out user to the English sign-in page", async ({
    page,
  }) => {
    await page.context().clearCookies();
    const response = await page.goto("/en");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/en\/sign-in$/);
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toHaveCount(0);
  });

  test("the owner sets the organization timezone on /organization and the audit log records it", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/dashboard");

    await page
      .getByRole("link", { name: organizationsPl["nav-settings"] })
      .click();
    await expect(page).toHaveURL(/\/organization$/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: organizationsPl["settings-title"],
      }),
    ).toBeVisible();

    await page.getByRole("combobox").first().click();
    await page.getByRole("option", { name: /Europe\/Warsaw$/ }).click();
    await page
      .getByRole("button", { name: organizationsPl["timezone-save"] })
      .click();
    await expect(
      page.getByText(organizationsPl["toast-timezone-saved"]),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByRole("combobox").first()).toContainText(
      "Europe/Warsaw",
    );

    await page.goto("/audit-log");
    await expect(
      page.getByRole("table").getByRole("row").filter({
        hasText: "Zmieniono strefę czasową organizacji",
      }),
    ).toHaveCount(1);
  });

  test("a member has no organization settings link and /organization is not found", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, JAN.email, JAN.newPassword);
    await page.goto("/dashboard");
    await expect(page.getByText(`Witaj, ${JAN.name}`)).toBeVisible();

    await expect(
      page.getByRole("link", { name: organizationsPl["nav-settings"] }),
    ).toHaveCount(0);
    await expect(page.locator('a[href$="/organization"]')).toHaveCount(0);

    const response = await page.goto("/organization");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Nie znaleziono strony" }),
    ).toBeVisible();
  });

  test("the dev console is absent from the production build even with GATO_DEVTOOLS=true", async ({
    page,
    baseURL,
  }) => {
    await expectDevtoolsAbsentFromBuild(page, baseURL!);
  });
});
