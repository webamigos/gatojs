import { expect, type Page } from "@playwright/test";

const API_ROUTES = [
  { method: "GET", path: "/api/gato/devtools/snapshot" },
  { method: "GET", path: "/api/gato/devtools/stream" },
  { method: "GET", path: "/api/gato/devtools/entries" },
  { method: "POST", path: "/api/gato/devtools/session" },
] as const;

const BROWSER_HEADERS = [
  { "sec-fetch-site": "same-origin" },
  {} as Record<string, string>,
];

export async function expectDevtoolsAbsentFromBuild(
  page: Page,
  baseURL: string,
): Promise<void> {
  await page.goto("/sign-in");
  await expect(page.locator("[data-gato-devtools-button]")).toHaveCount(0);
  await expect(page.locator("[data-gato-devtools]")).toHaveCount(0);

  const html = await (await page.request.get("/sign-in")).text();
  expect(html).not.toContain("gato-devtools");
  expect(html).not.toContain("__GATO_DEVTOOLS_");

  for (const route of API_ROUTES) {
    for (const headers of BROWSER_HEADERS) {
      const response = await page.request.fetch(`${baseURL}${route.path}`, {
        method: route.method,
        headers:
          route.method === "POST" ? { origin: baseURL, ...headers } : headers,
        failOnStatusCode: false,
      });
      expect(
        response.status(),
        `${route.method} ${route.path} ${JSON.stringify(headers)}`,
      ).toBe(404);
    }
  }

  const popout = await page.request.get("/gato-devtools", {
    failOnStatusCode: false,
  });
  expect(popout.status()).toBe(404);
}
