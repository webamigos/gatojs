import { expect, test } from "@playwright/test";
import { expectDevtoolsAbsentFromBuild } from "./devtools-absence";
import { LABELS, signIn, signUp, t } from "./helpers";

const AMY = {
  name: "Amy",
  email: "amy@test.pl",
  password: "AmyPassword123!",
};
const BEN = {
  name: "Ben",
  email: "ben@test.pl",
  password: "BenPassword123!",
};

test.describe.configure({ mode: "serial" });

test.describe("MULTI_ORG=true, AUTH_PUBLIC_SIGNUP=true", () => {
  test("Amy's sign-up creates her organization and shows the OrgSwitcher", async ({
    page,
  }) => {
    await signUp(page, AMY);
    await signIn(page, AMY.email, AMY.password);

    const organizationName = t("organizations.default-organization-name", {
      name: AMY.name,
    });
    const switcher = page
      .getByRole("complementary")
      .getByRole("group", { name: LABELS.orgSwitcher })
      .getByRole("button", {
        name: t("organizations.switcher-current", { name: organizationName }),
        exact: true,
      });
    await expect(switcher).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("group", { name: LABELS.orgSwitcher }),
    ).toHaveCount(0);
    await expect(page.locator('[data-slot="app-header-actions"]')).toBeHidden();
    await switcher.click();
    await expect(
      page.getByRole("menuitemradio", { name: organizationName }),
    ).toBeChecked();
    await page
      .getByRole("menuitem", { name: LABELS.createOrganization })
      .click();
    await expect(
      page.getByRole("dialog", { name: LABELS.createOrganization }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto("/users");
    await expect(
      page.getByRole("heading", {
        name: t("organizations.default-organization-name", { name: AMY.name }),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("cell", { name: AMY.email }),
    ).toBeVisible();
  });

  test("on a phone Amy finds the switcher in the drawer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, AMY.email, AMY.password);

    const switcher = page.getByRole("group", { name: LABELS.orgSwitcher });
    await expect(switcher).toBeHidden();
    await page.getByRole("button", { name: t("sidebar.open-menu") }).click();
    await expect(switcher).toBeVisible();
    await switcher.getByRole("button").click();
    await expect(
      page.getByRole("menuitemradio", {
        name: t("organizations.default-organization-name", { name: AMY.name }),
      }),
    ).toBeChecked();
    await expect(
      page.getByRole("menuitem", { name: LABELS.createOrganization }),
    ).toBeVisible();
  });

  test("Ben's sign-up creates a separate organization without Amy", async ({
    page,
  }) => {
    await signUp(page, BEN);
    await signIn(page, BEN.email, BEN.password);

    await page.goto("/users");
    await expect(
      page.getByRole("heading", {
        name: t("organizations.default-organization-name", { name: BEN.name }),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("cell", { name: BEN.email }),
    ).toBeVisible();
    await expect(page.getByText(AMY.email)).toHaveCount(0);
    await expect(page.getByText(AMY.name, { exact: true })).toHaveCount(0);
  });

  test("the dev console is absent from the production build even with GATO_DEVTOOLS=true", async ({
    page,
    baseURL,
  }) => {
    await expectDevtoolsAbsentFromBuild(page, baseURL!);
  });
});
