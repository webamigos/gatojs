import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { LABELS, signInThroughApi } from "./helpers";

const CONSOLE_LABEL = "Konsola deweloperska GatoJS";
const OPEN_BUTTON = "[data-gato-devtools-button]";
const COMMANDS_TAB = /^Komendy/;
const EVENTS_TAB = /^Zdarzenia/;
const REQUESTS_TAB = /^Żądania/;
const SETTINGS_TAB = "Ustawienia";
const THIS_PAGE_ONLY_LABEL = "Tylko ta strona";
const DETAILS_LABEL = "Szczegóły";
const RESIZE_LABEL = "Zmień wysokość konsoli";
const POPOUT_LABEL = "Wyświetl konsolę w osobnym oknie";
const SUSPEND = {
  menu: "Akcje konta",
  item: "Zawieś konto",
  reason: "Powód",
  sevenDays: "7 dni",
  submit: "Zawieś konto",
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
  await page.locator(OPEN_BUTTON).click();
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
  await dialog.getByLabel("Imię i nazwisko").fill(user.name);
  await dialog.getByLabel("Email").fill(user.email);
  await dialog.getByRole("button", { name: LABELS.inviteSubmit }).click();
}

async function suspend(page: Page, email: string): Promise<void> {
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: SUSPEND.menu }).click();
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
    await expect(eventDetails.getByText("Subskrybenci")).toBeVisible();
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

    await page.getByRole("button", { name: "Anuluj" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const panel = await openConsole(page);
    await panel.getByRole("tab", { name: COMMANDS_TAB }).click();
    const row = panel.getByRole("button", { name: /users\.invite/ }).first();
    await expect(row).toContainText("błąd");
    await row.click();
    await expect(
      panel.getByRole("group", { name: DETAILS_LABEL }),
    ).toContainText("kod: users.invite-email-exists");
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
      locale: "pl",
      baseURL: baseURL!,
      storageState: await page.context().storageState(),
    });
    const stale = await staleContext.newPage();
    await gotoWithOpenSession(stale, "/users");
    await expect(
      stale.getByRole("row").filter({ hasText: victim.email }),
    ).toBeVisible();

    await suspend(page, victim.email);
    await expect(page.getByText("Konto zostało zawieszone")).toBeVisible();

    await suspend(stale, victim.email);
    await expect(stale.getByText("Konto jest już zawieszone")).toBeVisible();

    await stale.keyboard.press("Escape");
    await expect(stale.getByRole("dialog")).toHaveCount(0);

    const panel = await openConsole(stale);
    const details = await selectEntry(panel, COMMANDS_TAB, "users.ban");
    await expect(details).toContainText("kod: users.already-suspended");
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
});
