import { expect, test } from "@playwright/test";

const SIGN_UP = "/en/sign-up";
const NEW_USER = {
  name: "Fiona Fields",
  email: "fiona-fields@test.pl",
  password: "FionaPassword123!",
  company: "Acme",
};

test.describe("sign-up fields on multi-org (public sign-up)", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.23" } });

  test("the fixture fields render and the consent checkbox starts unticked and links to the terms", async ({
    page,
  }) => {
    await page.goto(SIGN_UP);

    await expect(page.getByLabel("Company name")).toBeVisible();
    await expect(page.getByLabel(/I accept the terms/)).not.toBeChecked();
    await expect(
      page.getByRole("link", { name: "terms", exact: true }),
    ).toHaveAttribute("href", "/en/terms");
  });

  test("without the consent ticked the form shows the field message and sends no sign-up request", async ({
    page,
  }) => {
    const signUpRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/auth/sign-up/email")) {
        signUpRequests.push(request.url());
      }
    });
    await page.goto(SIGN_UP);

    await page.getByLabel("Full name").fill(NEW_USER.name);
    await page.getByLabel("Email").fill(NEW_USER.email);
    await page.locator("input#password").fill(NEW_USER.password);
    await page.getByLabel("Company name").fill(NEW_USER.company);
    await page.getByRole("button", { name: "Sign up", exact: true }).click();

    await expect(page.getByText("Check this field")).toBeVisible();
    expect(signUpRequests).toEqual([]);
  });

  test("with the fields filled and the consent ticked the account is created", async ({
    page,
  }) => {
    await page.goto(SIGN_UP);

    await page.getByLabel("Full name").fill(NEW_USER.name);
    await page.getByLabel("Email").fill(NEW_USER.email);
    await page.locator("input#password").fill(NEW_USER.password);
    await page.getByLabel("Company name").fill(NEW_USER.company);
    await page.getByLabel(/I accept the terms/).check();
    await page.getByRole("button", { name: "Sign up", exact: true }).click();

    await expect(
      page.getByText("Account created. Please sign in."),
    ).toBeVisible();
    await page.waitForURL(/\/sign-in$/);
  });

  test("the sign-up request without the consent is refused by the server", async ({
    page,
    baseURL,
  }) => {
    const response = await page.request.post("/api/auth/sign-up/email", {
      headers: { origin: baseURL ?? "" },
      data: {
        name: "Gus Forged",
        email: "gus-forged@test.pl",
        password: "GusPassword123!",
        signupFields: { "fixture.company": "Acme" },
      },
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_FIELD_INVALID",
      fieldId: "fixture.terms",
    });
  });
});
