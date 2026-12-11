import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const THEMES = ["light", "dark"];

const [specPath, outDir] = process.argv.slice(2);
if (!specPath || !outDir) {
  process.stderr.write("usage: node capture.mjs <spec.json> <out-dir>\n");
  process.exit(2);
}

const spec = JSON.parse(readFileSync(specPath, "utf8"));
const baseUrl = process.env.SHOT_BASE_URL ?? spec.baseUrl;
const email = process.env.SHOT_EMAIL;
const password = process.env.SHOT_PASSWORD;
const locale = process.env.SHOT_LOCALE ?? "en";
const shots = spec.shots ?? spec;

if (!baseUrl) {
  process.stderr.write("set SHOT_BASE_URL or baseUrl in the spec\n");
  process.exit(2);
}

async function openContext(browser, theme, viewport, authenticated) {
  const context = await browser.newContext({
    viewport,
    locale,
    colorScheme: theme,
    baseURL: baseUrl,
    isMobile: viewport.width < 600,
  });
  await context.addInitScript((value) => {
    localStorage.setItem("theme", value);
  }, theme);
  if (authenticated) {
    const response = await context.request.post("/api/auth/sign-in/email", {
      headers: { origin: baseUrl },
      data: { email, password },
    });
    if (!response.ok()) {
      throw new Error(`sign-in failed with status ${response.status()}`);
    }
  }
  return context;
}

const ACTIONS = {
  click: (page, { selector }) => page.locator(selector).click(),
  fill: (page, { selector, value }) => page.locator(selector).fill(value),
  press: (page, { value }) => page.keyboard.press(value),
  hover: (page, { selector }) => page.locator(selector).hover(),
  waitFor: (page, { selector }) => page.locator(selector).waitFor(),
  wait: (page, { ms }) => page.waitForTimeout(ms ?? 500),
};

async function runAction(page, action) {
  const run = ACTIONS[action.type];
  if (!run) {
    throw new Error(`unknown action type ${action.type}`);
  }
  await run(page, action);
}

async function capture(page, shot, theme, file) {
  await page.goto(shot.url, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value === "dark");
  }, theme);
  await page.addStyleTag({
    content: "nextjs-portal{display:none!important}",
  });
  for (const action of shot.actions ?? []) {
    await runAction(page, action);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: file, fullPage: shot.fullPage ?? true });
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const written = [];

try {
  for (const theme of THEMES) {
    for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
      const contexts = new Map();
      for (const shot of shots) {
        const authenticated = !shot.anonymous;
        if (authenticated && !(email && password)) {
          throw new Error(
            "set SHOT_EMAIL and SHOT_PASSWORD or mark shots anonymous",
          );
        }
        if (!contexts.has(authenticated)) {
          contexts.set(
            authenticated,
            await openContext(browser, theme, viewport, authenticated),
          );
        }
        const page = await contexts.get(authenticated).newPage();
        const file = join(outDir, `${shot.name}-${viewportName}-${theme}.png`);
        await capture(page, shot, theme, file);
        written.push(file);
        await page.close();
      }
      for (const context of contexts.values()) {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}

process.stdout.write(`${written.join("\n")}\n`);
