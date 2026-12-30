import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signInThroughApi, signUp } from "../helpers";

const NORA = {
  name: "Nora Menu",
  email: `nora-menu-${randomUUID().slice(0, 8)}@test.pl`,
  password: "NoraPassword123!",
};

test("an owner uses a group of the menu in the wide and in the narrow sidebar", async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signUp(page, NORA);
  await signInThroughApi(page, baseURL!, NORA.email, NORA.password);
  const menu = page.getByRole("navigation", { name: "Main menu" });
  const settings = menu.getByRole("button", { name: "Settings", exact: true });
  const auditLog = page.getByRole("link", { name: "Audit log", exact: true });
  const apiKeys = page.getByRole("link", { name: "API keys", exact: true });

  await test.step("the group is closed at the start", async () => {
    await page.goto("/en/dashboard");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(auditLog).toBeHidden();
  });

  await test.step("the person opens it and goes to a page in it", async () => {
    await settings.click();
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await auditLog.click();
    await page.waitForURL("**/en/audit-log");
    await expect(auditLog).toHaveAttribute("aria-current", "page");
  });

  await test.step("it is open after a reload, also on a page outside it", async () => {
    await page.reload();
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await page.goto("/en/dashboard");
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await expect(apiKeys).toBeVisible();
  });

  await test.step("the narrow sidebar has the group as an icon with a small menu", async () => {
    await page.getByRole("button", { name: "Collapse menu" }).click();
    await expect(apiKeys).toBeHidden();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Expand menu" }),
    ).toBeVisible();
    await settings.click();
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(apiKeys).toBeHidden();
    await expect(settings).toBeFocused();
    await settings.click();
    await apiKeys.click();
    await page.waitForURL("**/en/api-keys");
    await expect(apiKeys).toBeHidden();
  });

  expect(errors).toEqual([]);
});
