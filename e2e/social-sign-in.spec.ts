import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";

const SIGN_IN = "/en/sign-in";
const SIGN_UP_DISABLED_ERROR = "SIGNUP_DISABLED";
const HEADER_BANNER = "Fixture sign-in banner";
const WRAPPED_FORM_PANEL = "Fixture sign-in form panel";

function collectPolicyViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(`${message.type()}: ${message.text()}`);
    }
  });
  return violations;
}

test.describe("social sign-in on both projects", () => {
  test("the Google button sends the browser to accounts.google.com with the configured client id and logs no policy violation", async ({
    page,
  }, testInfo) => {
    const violations = collectPolicyViolations(page);
    const navigations: string[] = [];
    await page.route("https://accounts.google.com/**", async (route) => {
      navigations.push(route.request().url());
      await route.abort();
    });

    await page.goto(SIGN_IN);
    await page.getByRole("button", { name: "Continue with Google" }).click();

    await expect.poll(() => navigations.length).toBe(1);
    const target = new URL(navigations[0]);
    expect(target.host).toBe("accounts.google.com");
    expect(target.searchParams.get("client_id")).toBe("e2e-google-id");
    expect(violations, testInfo.project.name).toEqual([]);
  });

  test("a provider listed without keys has no button while the server runs and the sign-in page renders", async ({
    page,
  }) => {
    const response = await page.goto(SIGN_IN);

    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with GitHub" }),
    ).toHaveCount(0);
    await expect(page.getByText("GitHub")).toHaveCount(0);
  });

  test("a module contribution to auth.sign-in.header is visible on the sign-in page", async ({
    page,
  }) => {
    await page.goto(SIGN_IN);

    await expect(page.getByText(HEADER_BANNER)).toBeVisible();
  });

  test("a wrapped sign-in form renders its panel around the form", async ({
    page,
  }) => {
    await page.goto(SIGN_IN);

    await expect(page.getByText(WRAPPED_FORM_PANEL)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
  });
});

test.describe("sign-up link and refusal notice by sign-up mode", () => {
  test("invite-only: the recorded sign-up disabled error shows the notice and the card has no sign-up prompt", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "core-auth");

    await page.goto(`${SIGN_IN}?error=${SIGN_UP_DISABLED_ERROR}`);

    await expect(page.getByText("Sign-up is disabled")).toBeVisible();
    await expect(page.getByText("No account yet?")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Sign up" })).toHaveCount(0);
  });

  test("public sign-up: the prompt links to the sign-up page", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "multi-org");

    await page.goto(SIGN_IN);

    await expect(page.getByText("No account yet?")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/en/sign-up",
    );
  });
});
