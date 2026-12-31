import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import IntlMessageFormat from "intl-messageformat";
import { messagesForLocale } from "@/features/devtools/client/messages";
import { defaultLocale } from "@/i18n/config";
import { E2E_ADMIN } from "./env";
import { escapeRegExp, LABELS, signInThroughApi, t } from "./helpers";
import { label } from "./labels";

function consoleText(key: string, values?: Record<string, string>): string {
  const message = label(messagesForLocale(defaultLocale), key);
  if (values === undefined) {
    return message;
  }
  return String(new IntlMessageFormat(message, defaultLocale).format(values));
}

function tabName(key: string): RegExp {
  return new RegExp(`^${escapeRegExp(consoleText(key))}`);
}

const auditLogsInstalled = existsSync(
  path.resolve(process.cwd(), "src/features/audit-logs"),
);

const CONSOLE_LABEL = consoleText("panel.label");
const OPEN_BUTTON = "[data-gato-devtools-button]";
const COMMANDS_TAB = tabName("tabs.commands");
const EVENTS_TAB = tabName("tabs.events");
const REQUESTS_TAB = tabName("tabs.requests");
const DATABASE_TAB = tabName("tabs.database");
const CONTEXT_TAB = tabName("tabs.context");
const MODULES_TAB = tabName("tabs.modules");
const SLOTS_TAB = tabName("tabs.slots");
const SETTINGS_TAB = consoleText("tabs.settings");
const THIS_PAGE_ONLY_LABEL = consoleText("settings.thisPageOnly.label");
const DETAILS_LABEL = consoleText("entries.details");
const RESIZE_LABEL = consoleText("panel.resize");
const POPOUT_LABEL = consoleText("panel.popout");
const SUSPEND = {
  item: t("users.action-suspend"),
  reason: t("users.suspend-reason-label"),
  sevenDays: t("users.duration-7d"),
  submit: t("users.suspend-submit"),
};

const RUN_ID = Date.now().toString(36);

function throwaway(label: string) {
  return {
    name: `Console ${label}`,
    email: `console-${label}-${RUN_ID}@example.com`,
  };
}

async function signInAsAdmin(page: Page, baseURL: string): Promise<void> {
  await signInThroughApi(page, baseURL, E2E_ADMIN.email, E2E_ADMIN.password);
}

async function gotoWithOpenSession(page: Page, path: string): Promise<void> {
  const streamOpened = page.waitForResponse((response) =>
    response.url().includes("/api/gato/devtools/stream"),
  );
  await page.goto(path);
  await streamOpened;
}

function consolePanel(page: Page): Locator {
  return page.getByRole("region", { name: CONSOLE_LABEL });
}

async function openConsole(page: Page): Promise<Locator> {
  // WHY: a toast can lie over the button, and the mouse of a click that waits for it stops its
  // clock, so it never closes. A key does not need the place to be free.
  await page.locator(OPEN_BUTTON).press("Enter");
  const panel = consolePanel(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function inviteUser(
  page: Page,
  user: { name: string; email: string },
): Promise<void> {
  await page.getByRole("button", { name: LABELS.inviteUser }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(LABELS.inviteName).fill(user.name);
  await dialog.getByLabel(LABELS.inviteEmail).fill(user.email);
  await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
}

async function suspend(
  page: Page,
  user: { name: string; email: string },
): Promise<void> {
  const row = page.getByRole("row").filter({ hasText: user.email });
  await row
    .getByRole("button", { name: t("users.action-menu", { name: user.name }) })
    .click();
  await page.getByRole("menuitem", { name: SUSPEND.item }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(SUSPEND.reason).fill("spam");
  await dialog.locator("#suspend-duration").click();
  await page.getByRole("option", { name: SUSPEND.sevenDays }).click();
  await dialog
    .getByRole("button", { name: SUSPEND.submit, exact: true })
    .click();
}

async function selectEntry(
  panel: Locator,
  tab: RegExp,
  title: string,
): Promise<Locator> {
  await panel.getByRole("tab", { name: tab }).click();
  await panel
    .getByRole("button", { name: new RegExp(title) })
    .first()
    .click();
  return panel.getByRole("group", { name: DETAILS_LABEL });
}

async function dragSeparator(
  page: Page,
  panel: Locator,
  deltaY: number,
): Promise<void> {
  const handle = panel.getByRole("separator", { name: RESIZE_LABEL });
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + deltaY, { steps: 10 });
  await page.mouse.up();
}

async function databaseRowsAtLeast(
  page: Page,
  rows: Locator,
  minimum: number,
): Promise<void> {
  for (let load = 0; load < 30 && (await rows.count()) < minimum; load += 1) {
    await gotoWithOpenSession(page, "/users");
    await expect(rows.first()).toBeVisible();
  }
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(minimum);
}

async function contentLeftEdge(body: Locator): Promise<number> {
  return body.evaluate((element) => {
    const bodyBox = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const innerWidth =
      bodyBox.width -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    const lefts = Array.from(element.querySelectorAll("*"))
      .map((child) => child.getBoundingClientRect())
      .filter(
        (box) => box.width > 0 && box.height > 0 && box.width < innerWidth - 1,
      )
      .map((box) => box.left);
    return Math.min(...lefts) - bodyBox.left;
  });
}

async function panelHeight(panel: Locator): Promise<number> {
  return (await panel.boundingBox())!.height;
}

test.describe.configure({ mode: "serial" });

test.describe("dev console on a dev server with TARGET_ENV=local", () => {
  test("the button sits 16 px from the right edge and opens a panel half the viewport high", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/dashboard");

    const button = page.locator(OPEN_BUTTON);
    await expect(button).toBeVisible();
    const viewport = page.viewportSize()!;
    const buttonBox = (await button.boundingBox())!;
    expect(viewport.width - (buttonBox.x + buttonBox.width)).toBeCloseTo(16, 0);

    const panel = await openConsole(page);
    const panelBox = (await panel.boundingBox())!;
    expect(
      Math.abs(panelBox.height - viewport.height * 0.5),
    ).toBeLessThanOrEqual(2);
  });

  test("dragging the separator with the mouse resizes the panel and the height survives a reload", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/dashboard");
    const panel = await openConsole(page);
    const initial = await panelHeight(panel);

    await dragSeparator(page, panel, -150);
    await expect
      .poll(async () => Math.abs((await panelHeight(panel)) - (initial + 150)))
      .toBeLessThanOrEqual(4);
    const grown = await panelHeight(panel);

    await dragSeparator(page, panel, 100);
    await expect
      .poll(async () => Math.abs((await panelHeight(panel)) - (grown - 100)))
      .toBeLessThanOrEqual(4);
    const shrunk = await panelHeight(panel);

    await page.reload();
    const reloaded = consolePanel(page);
    await expect(reloaded).toBeVisible();
    expect(
      Math.abs((await panelHeight(reloaded)) - shrunk),
    ).toBeLessThanOrEqual(4);
  });

  test("the Next dev indicator does not intersect the open panel", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/dashboard");
    await page
      .locator("nextjs-portal")
      .first()
      .waitFor({ state: "attached", timeout: 10_000 })
      .catch(() => undefined);
    test.skip(
      (await page.locator("nextjs-portal").count()) === 0,
      "Next renders no dev indicator in this setup",
    );

    const panel = await openConsole(page);
    const panelBox = (await panel.boundingBox())!;

    const overlapping = await page.evaluate((box) => {
      const portal = document.querySelector("nextjs-portal");
      const elements = Array.from(
        portal?.shadowRoot?.querySelectorAll("*") ?? [],
      );
      return elements.filter((element) => {
        const rect = element.getBoundingClientRect();
        const small =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.width < window.innerWidth / 2;
        return (
          small &&
          rect.bottom > box.y &&
          rect.top < box.y + box.height &&
          rect.right > box.x &&
          rect.left < box.x + box.width
        );
      }).length;
    }, panelBox);

    expect(overlapping).toBe(0);
  });

  for (const state of ["closed", "open"] as const) {
    test(`the error overlay of Next has the full size of the window while the console is ${state}`, async ({
      page,
      baseURL,
    }) => {
      await signInAsAdmin(page, baseURL!);
      await gotoWithOpenSession(page, "/dashboard");
      if (state === "open") {
        await openConsole(page);
      }

      await page.evaluate(() => {
        setTimeout(() => {
          throw new Error("overlay probe");
        });
      });
      const portal = page.locator("nextjs-portal");
      await portal
        .locator('[data-issues-open][data-issues-tab="errors"]')
        .click();

      const overlay = portal.locator("[data-nextjs-dialog]");
      await expect(overlay).toContainText("overlay probe");
      await expect
        .poll(async () => (await overlay.boundingBox())?.height ?? 0)
        .toBeGreaterThan(100);
      const window = page.viewportSize()!;
      const backdrop = portal.locator("[data-nextjs-dialog-backdrop]");
      await expect
        .poll(async () => (await backdrop.boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(window.height - 1);
      const box = (await backdrop.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(window.width - 20);
      expect(Math.abs(box.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.y)).toBeLessThanOrEqual(1);
    });

    test(`the Next dev indicator keeps its place in the window after scrolling while the console is ${state}`, async ({
      page,
      baseURL,
    }) => {
      await signInAsAdmin(page, baseURL!);
      await gotoWithOpenSession(page, "/dashboard");
      if (state === "open") {
        await openConsole(page);
      }
      const indicator = page.locator("nextjs-portal #devtools-indicator");
      await indicator.waitFor({ state: "attached" });
      const topAfterScrollingTo = (top: number) =>
        indicator.evaluate(async (element, target) => {
          window.scrollTo({ top: target, behavior: "instant" });
          await new Promise((resolve) => setTimeout(resolve, 500));
          return {
            scrolled: window.scrollY,
            top: element.getBoundingClientRect().top,
          };
        }, top);
      await page.evaluate(() => {
        const filler = document.createElement("div");
        filler.style.height = "3000px";
        document.body.append(filler);
      });

      const scrolled = await topAfterScrollingTo(800);
      const back = await topAfterScrollingTo(0);

      expect(scrolled.scrolled).toBe(800);
      expect(back.scrolled).toBe(0);
      expect(Math.abs(scrolled.top - back.top)).toBeLessThanOrEqual(1);
    });
  }

  test("inviting a user lists users.invite with its steps emitting event:users.invited before event:organizations.member-added and the users.invited event", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/users");
    await inviteUser(page, throwaway("invite"));
    await expect(page.getByText(LABELS.invited)).toBeVisible();

    const panel = await openConsole(page);
    const commandDetails = await selectEntry(
      panel,
      COMMANDS_TAB,
      "users.invite",
    );
    const steps = commandDetails.getByRole("listitem");
    await expect(steps.filter({ hasText: "event:users.invited" })).toHaveCount(
      1,
    );
    await expect(steps.last()).toContainText(
      "event:organizations.member-added",
    );
    await expect(steps.nth(-2)).toContainText("event:users.invited");

    const eventDetails = await selectEntry(panel, EVENTS_TAB, "users.invited");
    await expect(eventDetails).toContainText("users.invited");
    if (auditLogsInstalled) {
      await expect(
        eventDetails.getByText(consoleText("events.subscribersHeading")),
      ).toBeVisible();
    }
  });

  test("a refused invite shows the failed badge and the red dot on the button", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/users");
    await inviteUser(page, { name: "Admin Again", email: E2E_ADMIN.email });

    const button = page.locator(OPEN_BUTTON);
    await expect(button.locator('[data-status="error"]')).toBeVisible();

    await page.getByRole("button", { name: t("common.cancel") }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const panel = await openConsole(page);
    await panel.getByRole("tab", { name: COMMANDS_TAB }).click();
    const row = panel.getByRole("button", { name: /users\.invite/ }).first();
    await expect(row).toContainText(consoleText("badges.failed"));
    await row.click();
    await expect(
      panel.getByRole("group", { name: DETAILS_LABEL }),
    ).toContainText(
      consoleText("commands.code", { code: "users.invite-email-exists" }),
    );
  });

  test("a refused suspension shows its literal error code in the Commands tab", async ({
    page,
    browser,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    const victim = throwaway("ban");
    await gotoWithOpenSession(page, "/users");
    await inviteUser(page, victim);
    await expect(page.getByText(LABELS.invited)).toBeVisible();
    await page.reload();

    const staleContext = await browser.newContext({
      locale: defaultLocale,
      baseURL: baseURL!,
      storageState: await page.context().storageState(),
    });
    const stale = await staleContext.newPage();
    await gotoWithOpenSession(stale, "/users");
    await expect(
      stale.getByRole("row").filter({ hasText: victim.email }),
    ).toBeVisible();

    await suspend(page, victim);
    await expect(page.getByText(t("users.toast-suspended"))).toBeVisible();

    await suspend(stale, victim);
    await expect(
      stale.getByText(t("users.errors.already-suspended")),
    ).toBeVisible();

    await stale.keyboard.press("Escape");
    await expect(stale.getByRole("dialog")).toHaveCount(0);

    const panel = await openConsole(stale);
    const details = await selectEntry(panel, COMMANDS_TAB, "users.ban");
    await expect(details).toContainText(
      consoleText("commands.code", { code: "users.already-suspended" }),
    );
    await staleContext.close();
  });

  test("pop-out opens one window named gato-devtools, closes the docked panel and receives new entries", async ({
    page,
    context,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/users");
    const panel = await openConsole(page);

    const popupPromise = context.waitForEvent("page");
    await panel.getByRole("button", { name: POPOUT_LABEL }).click();
    const popup = await popupPromise;
    await popup.waitForLoadState();

    expect(await popup.evaluate(() => window.name)).toBe("gato-devtools");
    expect(new URL(popup.url()).pathname).toBe("/gato-devtools");
    await expect(consolePanel(page)).toHaveCount(0);
    expect(context.pages()).toHaveLength(2);

    await page.locator(OPEN_BUTTON).click();
    expect(context.pages()).toHaveLength(2);
    await expect(consolePanel(page)).toHaveCount(0);

    await inviteUser(page, throwaway("popout"));
    await expect(page.getByText(LABELS.invited)).toBeVisible();

    const popupPanel = consolePanel(popup);
    await popupPanel.getByRole("tab", { name: COMMANDS_TAB }).click();
    await expect(
      popupPanel.getByRole("button", { name: /users\.invite/ }),
    ).toBeVisible();
  });

  test("with This page only on, the Requests tab lists the open page's request and not another page's", async ({
    page,
    baseURL,
  }) => {
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/dashboard");
    await page.goto("/users");
    const panel = await openConsole(page);

    await panel.getByRole("tab", { name: SETTINGS_TAB }).click();
    await panel.getByRole("switch", { name: THIS_PAGE_ONLY_LABEL }).check();
    await panel.getByRole("tab", { name: REQUESTS_TAB }).click();

    await expect(
      panel.getByRole("button", { name: /GET \/users/ }).first(),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: /GET \/dashboard/ }),
    ).toHaveCount(0);
  });
  test("clicking the last of 40 Database entries shows its details in view, inside the panel body", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signInAsAdmin(page, baseURL!);
    await gotoWithOpenSession(page, "/users");
    const panel = await openConsole(page);
    await panel.getByRole("tab", { name: DATABASE_TAB }).click();
    const body = panel.getByRole("tabpanel");
    const rows = body.getByRole("listitem").getByRole("button");

    await databaseRowsAtLeast(page, rows, 40);
    const last = rows.nth((await rows.count()) - 1);
    await last.scrollIntoViewIfNeeded();
    await last.click();

    const details = panel.getByRole("group", { name: DETAILS_LABEL });
    await expect(details).toBeInViewport();
    await expect(details.locator(":scope > *").first()).toBeInViewport();
    const bodyBox = (await body.boundingBox())!;
    const detailsBox = (await details.boundingBox())!;
    expect(detailsBox.y).toBeGreaterThanOrEqual(bodyBox.y - 1);
    expect(detailsBox.y).toBeLessThan(bodyBox.y + bodyBox.height);
    expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
  });

  const LEFT_ALIGNED_TABS: {
    name: string;
    tab: RegExp | string;
    ready: (body: Locator) => Locator;
  }[] = [
    {
      name: "Context",
      tab: CONTEXT_TAB,
      ready: (body) =>
        body.getByRole("heading", { name: consoleText("context.flags") }),
    },
    {
      name: "Settings",
      tab: SETTINGS_TAB,
      ready: (body) => body.getByText(consoleText("settings.shortcut.label")),
    },
    {
      name: "Modules",
      tab: MODULES_TAB,
      ready: (body) => body.getByRole("listitem").first(),
    },
    {
      name: "Slots",
      tab: SLOTS_TAB,
      ready: (body) =>
        body
          .getByText(consoleText("slots.empty"))
          .or(body.getByRole("listitem"))
          .first(),
    },
  ];

  for (const { name, tab, ready } of LEFT_ALIGNED_TABS) {
    test(`the ${name} tab content starts within 24 px of the panel body's left edge at 1280 px`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await signInAsAdmin(page, baseURL!);
      await gotoWithOpenSession(page, "/dashboard");
      const panel = await openConsole(page);
      expect((await panel.boundingBox())!.width).toBeGreaterThanOrEqual(1270);
      await panel.getByRole("tab", { name: tab }).click();
      const body = panel.getByRole("tabpanel");
      await expect(ready(body)).toBeVisible();

      const left = await contentLeftEdge(body);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left).toBeLessThanOrEqual(24);
    });
  }
});
