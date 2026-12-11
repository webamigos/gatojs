import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { signInThroughApi } from "./helpers";

test.describe("dev server with GATO_DEVTOOLS=false", () => {
  test("the button is absent and the snapshot route answers 404", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("[data-gato-devtools-button]")).toHaveCount(0);
    await expect(page.locator("[data-gato-devtools]")).toHaveCount(0);

    const browserHeaders: Record<string, string>[] = [
      { "sec-fetch-site": "same-origin" },
      {},
    ];
    for (const headers of browserHeaders) {
      const snapshot = await page.request.get("/api/gato/devtools/snapshot", {
        headers,
        failOnStatusCode: false,
      });
      expect(snapshot.status()).toBe(404);
    }
  });
});
