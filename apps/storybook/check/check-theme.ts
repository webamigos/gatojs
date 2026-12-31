import type { Browser, Page } from "@playwright/test";
import type { Theme } from "../.storybook/theme";

const PREVIEW = "#storybook-preview-iframe";
const TIMEOUT_MS = 20_000;
const PAGES = ["/story/ui-button--default", "/docs/ui-button--docs"];

async function untilTheme(page: Page, theme: Theme): Promise<void> {
  await page.waitForFunction(
    (expected) => document.documentElement.style.colorScheme === expected,
    theme,
    { timeout: TIMEOUT_MS },
  );
  await page
    .frameLocator(PREVIEW)
    .locator(theme === "dark" ? "html.dark" : "html:not(.dark)")
    .waitFor({ state: "attached", timeout: TIMEOUT_MS });
}

async function chooseTheme(page: Page, from: string, to: string) {
  await page.getByRole("button", { name: from }).click();
  await page.getByRole("option", { name: to }).click();
}

async function followTheme(browser: Browser, url: string, path: string) {
  const context = await browser.newContext({ colorScheme: "dark" });
  const page = await context.newPage();
  const step = async (name: string, theme: Theme) => {
    try {
      await untilTheme(page, theme);
    } catch {
      throw new Error(`${path}: ${name} should be ${theme}`);
    }
  };
  try {
    await page.goto(`${url}/index.html?path=${path}`);
    await page
      .frameLocator(PREVIEW)
      .getByRole("button", { name: "Save changes" })
      .first()
      .waitFor({ timeout: TIMEOUT_MS });
    await step("a dark system", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await step("a system that turned light", "light");
    await chooseTheme(page, "System theme", "Dark theme");
    await step("the dark choice on a light system", "dark");
  } finally {
    await context.close();
  }
}

export async function themeProblems(
  browser: Browser,
  url: string,
): Promise<string[]> {
  const results = await Promise.allSettled(
    PAGES.map((path) => followTheme(browser, url, path)),
  );
  return results.flatMap((result) =>
    result.status === "rejected" ? [String(result.reason)] : [],
  );
}
