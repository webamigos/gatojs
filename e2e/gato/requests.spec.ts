import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";
import { Client } from "pg";
import { E2E_ADMIN, E2E_DATABASE_URL } from "../env";
import { signInThroughApi } from "../helpers";

const REQUESTS = "/en/requests";
const SUFFIX = randomUUID().slice(0, 8);
const STATUS_CHANGED =
  "The status has changed in the meantime. Check it and try again";
const RECORD_CHANGED =
  "Somebody saved this record first. Your changes are not saved.";

const APPROVAL_SAVED = "Approval saved. Others still have to approve";
const ALREADY_ARCHIVED = "This record is already archived";
const DENIED = "You do not have permission";
const VALUES_CHANGED =
  "The record has changed in the meantime. Check it and try again";

interface Person {
  name: string;
  email: string;
}

const ANNA: Person = {
  name: "Anna Owner",
  email: `anna-${SUFFIX}@test.pl`,
};
const BASIA: Person = {
  name: "Basia Member",
  email: `basia-${SUFFIX}@test.pl`,
};
const HANNA: Person = {
  name: "Hanna Head",
  email: `hanna-${SUFFIX}@test.pl`,
};
const FILIP: Person = {
  name: "Filip Finance",
  email: `filip-${SUFFIX}@test.pl`,
};
const SUPPORT: Person = {
  name: "Sven Service",
  email: `sven-${SUFFIX}@test.pl`,
};

type Cookies = Parameters<ReturnType<Page["context"]>["addCookies"]>[0];

const cookiesOf = new Map<Person, Cookies>();

async function withDb<T>(run: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    return await run(db);
  } finally {
    await db.end();
  }
}

// WHY: the password of the admin is copied, so that no person needs an invitation mail.
async function addPerson(
  { name, email }: Person,
  role: "user" | "superadmin",
): Promise<string> {
  const id = randomUUID();
  await withDb(async (db) => {
    await db.query(
      `insert into users (id, name, email, role, email_verified, updated_at)
       values ($1, $2, $3, $4, true, now())`,
      [id, name, email, role],
    );
    const { rowCount } = await db.query(
      `insert into accounts (id, account_id, provider_id, user_id, password, updated_at)
       select gen_random_uuid(), $1::text, 'credential', $1::uuid, a.password, now()
         from accounts a join users u on u.id = a.user_id
        where u.email = $2 and a.provider_id = 'credential'`,
      [id, E2E_ADMIN.email],
    );
    expect(rowCount).toBe(1);
  });
  return id;
}

async function addMember(
  person: Person,
  role: "owner" | "member" | "head" | "finance",
): Promise<void> {
  const userId = await addPerson(person, "user");
  await withDb(async (db) => {
    const { rowCount } = await db.query(
      `insert into members (id, organization_id, user_id, role)
       select gen_random_uuid(), id, $1, $2 from organizations
        order by created_at limit 1`,
      [userId, role],
    );
    expect(rowCount).toBe(1);
  });
}

async function setMemberRole(
  { email }: Person,
  role: "admin" | "member",
): Promise<void> {
  await withDb(async (db) => {
    const { rowCount } = await db.query(
      `update members set role = $1
        where user_id = (select id from users where email = $2)`,
      [role, email],
    );
    expect(rowCount).toBe(1);
  });
}

async function removeEverything(): Promise<void> {
  await withDb(async (db) => {
    await db.query(
      `delete from status_changes where workflow = 'requests.request'`,
    );
    await db.query(`delete from requests`);
    await db.query(`delete from users where email = any($1)`, [
      [ANNA, BASIA, HANNA, FILIP, SUPPORT].map(({ email }) => email),
    ]);
  });
}

async function currentMonth(): Promise<string> {
  const { rows } = await withDb((db) =>
    db.query<{ month: string }>(
      `select to_char(now() at time zone coalesce(timezone, 'UTC'), 'MM/YYYY') as month
         from organizations order by created_at limit 1`,
    ),
  );
  return rows[0].month;
}

async function openAs(
  browser: Browser,
  person: Person,
  options: BrowserContextOptions = {},
  beforeOpening: (page: Page) => void = () => {},
): Promise<Page> {
  const context = await browser.newContext(options);
  await context.addCookies(cookiesOf.get(person) ?? []);
  const page = await context.newPage();
  beforeOpening(page);
  await page.goto(REQUESTS);
  return page;
}

function rowOf(page: Page, title: string): Locator {
  return page
    .getByRole("table", { name: "Requests" })
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: title, exact: true }) });
}

function status(scope: Locator, label: string): Locator {
  return scope.getByText(label, { exact: true });
}

function changeStatus(scope: Locator): Locator {
  return scope.getByRole("button", { name: /^Change status/ });
}

function numberIn(row: Locator): Locator {
  return row.getByRole("link", { name: /^REQ\// });
}

function archiveButton(scope: Locator): Locator {
  return scope.getByRole("button", { name: /^Archive: REQ\// });
}

function restoreButton(scope: Locator): Locator {
  return scope.getByRole("button", { name: /^Restore: REQ\// });
}

// WHY: a click before the page is hydrated does nothing, so the click is repeated.
async function openArchiveDialog(page: Page, title: string): Promise<Locator> {
  const dialog = page.getByRole("dialog", { name: "Archive this record?" });
  await expect(async () => {
    if (!(await dialog.isVisible())) {
      await archiveButton(rowOf(page, title)).click({ timeout: 1_000 });
    }
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  return dialog;
}

async function confirmArchive(dialog: Locator): Promise<void> {
  await dialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function showArchived(page: Page): Promise<void> {
  await expect(async () => {
    await page
      .getByRole("button", { name: "Archived", exact: true })
      .click({ timeout: 1_000 });
    await expect(page).toHaveURL(/[?&]archived=true/, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

async function typeNewTitle(page: Page, title: string): Promise<void> {
  await expect(async () => {
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
    await expect(
      page.getByRole("button", { name: "Add request", exact: true }),
    ).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

async function createRequest(
  page: Page,
  title: string,
  amount?: string,
): Promise<void> {
  await typeNewTitle(page, title);
  if (amount !== undefined) {
    await amountField(page).fill(amount);
  }
  await page.getByRole("button", { name: "Add request", exact: true }).click();
  await expect(status(rowOf(page, title), "Draft")).toBeVisible();
}

// WHY: a click before the page is hydrated opens nothing, so the click is repeated.
async function openMenuIn(page: Page, scope: Locator): Promise<Locator> {
  const menu = page.getByRole("menu");
  await expect(async () => {
    if (!(await menu.isVisible())) {
      await changeStatus(scope).click({ timeout: 1_000 });
    }
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  return menu;
}

function openMenu(page: Page, title: string): Promise<Locator> {
  return openMenuIn(page, rowOf(page, title));
}

async function chooseIn(
  page: Page,
  scope: Locator,
  transition: string,
): Promise<void> {
  const menu = await openMenuIn(page, scope);
  await menu.getByRole("menuitem", { name: transition, exact: true }).click();
  await expect(menu).toBeHidden();
}

function choose(page: Page, title: string, transition: string): Promise<void> {
  return chooseIn(page, rowOf(page, title), transition);
}

interface Approval {
  item: string;
  amount: string;
}

// WHY: the menu item can have a count, the button of the dialog never has one.
async function approveIn(
  page: Page,
  scope: Locator,
  title: string,
  { item, amount }: Approval,
): Promise<void> {
  await chooseIn(page, scope, item);
  const dialog = page.getByRole("dialog", { name: item, exact: true });
  await expect(dialog.getByText(title, { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(`Amount: ${amount}`, { exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
}

function approve(
  page: Page,
  title: string,
  { item = "Approve", amount = "0" }: Partial<Approval> = {},
): Promise<void> {
  return approveIn(page, rowOf(page, title), title, { item, amount });
}

async function submittedByBasia(
  browser: Browser,
  title: string,
  { amount, shows = "Submitted" }: { amount?: string; shows?: string } = {},
): Promise<void> {
  const page = await openAs(browser, BASIA);
  await createRequest(page, title, amount);
  await choose(page, title, "Submit");
  await expect(status(rowOf(page, title), shows)).toBeVisible();
  await page.context().close();
}

function historyOn(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.locator("time") });
}

async function openHistory(page: Page, title: string): Promise<Locator> {
  await rowOf(page, title)
    .getByRole("link", { name: /^REQ\// })
    .click();
  await expect(page).toHaveURL(/\/en\/requests\/[0-9a-f-]{36}$/);
  return historyOn(page);
}

async function addOpenItem(requestTitle: string): Promise<void> {
  await withDb(async (db) => {
    const { rowCount } = await db.query(
      `insert into request_items (id, organization_id, request_id, title)
       select gen_random_uuid(), organization_id, id, 'Delivery'
         from requests where title = $1`,
      [requestTitle],
    );
    expect(rowCount).toBe(1);
  });
}

async function removeItems(requestTitle: string): Promise<void> {
  await withDb(async (db) => {
    const { rowCount } = await db.query(
      `delete from request_items
        where request_id = (select id from requests where title = $1)`,
      [requestTitle],
    );
    expect(rowCount).toBe(1);
  });
}

async function pickMethod(page: Page, field: Locator): Promise<void> {
  if (await field.evaluate((element) => element.tagName === "SELECT")) {
    await field.selectOption({ label: "Transfer" });
    return;
  }
  await field.click();
  await page.getByRole("option", { name: "Transfer", exact: true }).click();
}

async function expectInsideOfWidth(
  locator: Locator,
  width: number,
): Promise<void> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
}

async function approvedForAnna(browser: Browser, title: string): Promise<void> {
  await submittedByBasia(browser, title);
  const page = await openAs(browser, ANNA);
  await approve(page, title);
  await expect(status(rowOf(page, title), "Approved")).toBeVisible();
  await page.context().close();
}

async function openPayment(page: Page, title: string): Promise<Locator> {
  await openRequest(page, title);
  await chooseIn(page, page.getByRole("main"), "Mark as paid");
  const dialog = page.getByRole("dialog", { name: "Mark as paid" });
  await expect(paymentDate(dialog)).toBeFocused();
  return dialog;
}

function paymentDate(dialog: Locator): Locator {
  return dialog.getByRole("textbox", { name: /^Payment date/ });
}

function calendarButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: "Open the calendar", exact: true });
}

function calendarOn(page: Page): Locator {
  return page.getByRole("dialog", { name: "Calendar", exact: true });
}

async function chooseDay(
  page: Page,
  dialog: Locator,
  day: string,
): Promise<void> {
  await calendarButton(dialog).click();
  await calendarOn(page)
    .getByRole("button", { name: day, exact: true })
    .click();
  await expect(calendarOn(page)).toBeHidden();
}

function amountField(page: Page): Locator {
  return page.getByRole("main").getByLabel("Amount", { exact: true });
}

function titleField(page: Page): Locator {
  return page.getByRole("textbox", { name: "Title", exact: true });
}

async function openRequest(page: Page, title: string): Promise<void> {
  await rowOf(page, title)
    .getByRole("link", { name: /^REQ\// })
    .click();
  await expect(titleField(page)).toHaveValue(title);
}

async function typeTitle(page: Page, title: string): Promise<void> {
  await titleField(page).fill(title);
  await expect(titleField(page)).toHaveValue(title);
}

function heading(page: Page, title: string): Locator {
  return page.getByRole("heading", { level: 1, name: title, exact: true });
}

async function saveTitle(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save", exact: true }).click();
}

test.describe("requests with a workflow on the overlay build", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.31" } });

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    await addMember(ANNA, "owner");
    await addMember(BASIA, "member");
    await addMember(HANNA, "head");
    await addMember(FILIP, "finance");
    await addPerson(SUPPORT, "superadmin");
    for (const person of [ANNA, BASIA, HANNA, FILIP, SUPPORT]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await signInThroughApi(page, baseURL!, person.email, E2E_ADMIN.password);
      cookiesOf.set(person, await context.cookies());
      await context.close();
    }
  });

  test.afterAll(async () => {
    await removeEverything();
  });

  test("a new request of Anna has a number of this month and the status Draft", async ({
    browser,
  }) => {
    const month = await currentMonth();
    const page = await openAs(browser, ANNA);

    await createRequest(page, "Desk");

    const number = rowOf(page, "Desk").getByRole("link", { name: /^REQ\// });
    await expect(number).toHaveText(new RegExp(`^REQ/\\d+/${month}$`));
    await page.context().close();
  });

  test("Basia submits it, and neither Basia nor Anna, who wrote it, is offered Approve", async ({
    browser,
  }) => {
    const basia = await openAs(browser, BASIA);
    await choose(basia, "Desk", "Submit");
    await expect(status(rowOf(basia, "Desk"), "Submitted")).toBeVisible();

    const menuOfBasia = await openMenu(basia, "Desk");
    await expect(menuOfBasia.getByRole("menuitem")).toHaveText([
      "Cancel request",
    ]);

    const anna = await openAs(browser, ANNA);
    const menuOfAnna = await openMenu(anna, "Desk");
    await expect(menuOfAnna.getByRole("menuitem")).toHaveText([
      "Cancel request",
    ]);
    await basia.context().close();
    await anna.context().close();
  });

  test("Anna approves a request of Basia, and the history has three rows", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Chair");
    const page = await openAs(browser, ANNA);

    await approve(page, "Chair");
    await expect(status(rowOf(page, "Chair"), "Approved")).toBeVisible();

    const history = await openHistory(page, "Chair");
    await expect(history).toHaveCount(3);
    await expect(history.nth(0)).toContainText("Approved");
    await expect(history.nth(0)).toContainText("Anna Owner");
    await expect(history.nth(1)).toContainText("Submitted");
    await expect(history.nth(1)).toContainText("Basia Member");
    await expect(history.nth(2)).toContainText("Created");
    await expect(history.nth(2)).toContainText("Basia Member");
    await page.context().close();
  });

  test("a second tab that still shows the old status cannot cancel an approved request", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Lamp");
    const first = await openAs(browser, ANNA);
    const second = await first.context().newPage();
    await second.goto(REQUESTS);
    await expect(status(rowOf(second, "Lamp"), "Submitted")).toBeVisible();

    await approve(first, "Lamp");
    await expect(status(rowOf(first, "Lamp"), "Approved")).toBeVisible();

    await choose(second, "Lamp", "Cancel request");
    const dialog = second.getByRole("dialog", { name: "Cancel request" });
    await dialog.getByRole("textbox", { name: /^Reason/ }).fill("Duplicate");
    await dialog
      .getByRole("button", { name: "Cancel request", exact: true })
      .click();

    await expect(
      second.getByText(STATUS_CHANGED, { exact: true }),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(status(rowOf(second, "Lamp"), "Approved")).toBeVisible();
    await first.context().close();
  });

  test("Anna cannot cancel without a reason, and the reason is in the history", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Shelf");
    const page = await openAs(browser, ANNA);
    await choose(page, "Shelf", "Cancel request");
    const dialog = page.getByRole("dialog", { name: "Cancel request" });
    const reason = dialog.getByRole("textbox", { name: /^Reason/ });
    const confirm = dialog.getByRole("button", {
      name: "Cancel request",
      exact: true,
    });

    await confirm.click();
    await expect(
      dialog.getByText("Enter a reason", { exact: true }),
    ).toBeVisible();
    await expect(reason).toHaveAttribute("aria-invalid", "true");
    await expect(dialog).toBeVisible();

    await reason.fill("Ordered twice");
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(status(rowOf(page, "Shelf"), "Cancelled")).toBeVisible();
    await expect(changeStatus(rowOf(page, "Shelf"))).toHaveCount(0);

    const history = await openHistory(page, "Shelf");
    await expect(history).toHaveCount(3);
    await expect(history.nth(0)).toContainText("Cancelled");
    await expect(history.nth(0)).toContainText("Ordered twice");
    await page.context().close();
  });

  test("closing the reason dialog changes nothing and gives the focus back to Change status", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Table");
    const page = await openAs(browser, ANNA);
    const dialog = page.getByRole("dialog", { name: "Cancel request" });

    await choose(page, "Table", "Cancel request");
    await dialog.getByRole("button", { name: "Go back", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(changeStatus(rowOf(page, "Table"))).toBeFocused();

    await choose(page, "Table", "Cancel request");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(changeStatus(rowOf(page, "Table"))).toBeFocused();
    await expect(status(rowOf(page, "Table"), "Submitted")).toBeVisible();
    await page.context().close();
  });

  test("a superadmin without a membership confirms service mode first, and the history says Support", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Clock");
    const page = await openAs(browser, SUPPORT);
    const serviceMode = page.getByRole("alertdialog", { name: "Service mode" });

    await approve(page, "Clock");
    await serviceMode
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(serviceMode).toBeHidden();
    await page.reload();
    await expect(status(rowOf(page, "Clock"), "Submitted")).toBeVisible();

    await approve(page, "Clock");
    await serviceMode
      .getByRole("button", { name: "Change", exact: true })
      .click();
    await expect(status(rowOf(page, "Clock"), "Approved")).toBeVisible();

    const history = await openHistory(page, "Clock");
    await expect(history).toHaveCount(3);
    await expect(history.nth(0)).toContainText("Approved");
    await expect(history.nth(0)).toContainText("Support");
    await expect(history.nth(0)).not.toContainText("Sven Service");
    await page.context().close();
  });

  test("two people edit one request, and the second one sees the notice instead of overwriting the first", async ({
    browser,
  }) => {
    const anna = await openAs(browser, ANNA);
    await createRequest(anna, "Sofa");
    const basia = await openAs(browser, BASIA);
    await typeNewTitle(basia, "Only to see that the page is ready");
    await openRequest(anna, "Sofa");
    await openRequest(basia, "Sofa");
    const notice = basia.getByRole("alert").filter({ hasText: RECORD_CHANGED });

    await typeTitle(anna, "Sofa of Anna");
    await saveTitle(anna);
    await expect(heading(anna, "Sofa of Anna")).toBeVisible();

    await typeTitle(basia, "Sofa of Basia");
    await saveTitle(basia);
    await expect(notice).toBeVisible();
    await expect(titleField(basia)).toHaveValue("Sofa of Basia");
    await anna.reload();
    await expect(heading(anna, "Sofa of Anna")).toBeVisible();

    await basia
      .getByRole("button", { name: "Load the current version", exact: true })
      .click();
    await expect(notice).toBeHidden();
    await expect(titleField(basia)).toHaveValue("Sofa of Anna");

    await typeTitle(basia, "Sofa of Basia");
    await saveTitle(basia);
    await expect(heading(basia, "Sofa of Basia")).toBeVisible();
    await expect(notice).toBeHidden();
    await anna.reload();
    await expect(heading(anna, "Sofa of Basia")).toBeVisible();
    await anna.context().close();
    await basia.context().close();
  });

  test("a request for 12,000 needs the head and finance, and the history shows both", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Server", {
      amount: "12000",
      shows: "Submitted · 0 of 2",
    });
    const hanna = await openAs(browser, HANNA);
    await approve(hanna, "Server", {
      item: "Approve (0 of 2)",
      amount: "12,000",
    });
    await expect(
      hanna.getByText(APPROVAL_SAVED, { exact: true }),
    ).toBeVisible();
    await expect(
      status(rowOf(hanna, "Server"), "Submitted · 1 of 2"),
    ).toBeVisible();

    const filip = await openAs(browser, FILIP);
    await approve(filip, "Server", {
      item: "Approve (1 of 2)",
      amount: "12,000",
    });
    await expect(status(rowOf(filip, "Server"), "Approved")).toBeVisible();

    const history = await openHistory(filip, "Server");
    await expect(history).toHaveCount(4);
    await expect(history.nth(0)).toContainText("Approved");
    await expect(history.nth(0)).toContainText("Filip Finance");
    await expect(history.nth(1)).toContainText("Approval given: Approve");
    await expect(history.nth(1)).toContainText("Hanna Head");
    await hanna.context().close();
    await filip.context().close();
  });

  test("a new amount starts the approvals again, and finance cannot approve the old one", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Printer", {
      amount: "12000",
      shows: "Submitted · 0 of 2",
    });
    const hanna = await openAs(browser, HANNA);
    await approve(hanna, "Printer", {
      item: "Approve (0 of 2)",
      amount: "12,000",
    });
    await expect(
      status(rowOf(hanna, "Printer"), "Submitted · 1 of 2"),
    ).toBeVisible();
    const filip = await openAs(browser, FILIP);
    await openRequest(filip, "Printer");
    const page = filip.getByRole("main");
    const notice = page.getByRole("alert").filter({ hasText: RECORD_CHANGED });
    await expect(amountField(filip)).toHaveValue("12000");
    await expect(status(page, "Submitted · 1 of 2")).toBeVisible();

    const basia = await openAs(browser, BASIA);
    await typeNewTitle(basia, "Only to see that the page is ready");
    await openRequest(basia, "Printer");
    await amountField(basia).fill("13000");
    await basia.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      status(basia.getByRole("main"), "Submitted · 0 of 2"),
    ).toBeVisible();

    await approveIn(filip, page, "Printer", {
      item: "Approve (1 of 2)",
      amount: "12,000",
    });
    await expect(
      filip.getByText(VALUES_CHANGED, { exact: true }),
    ).toBeVisible();
    await expect(status(page, "Submitted · 0 of 2")).toBeVisible();
    await expect(
      page.getByText("Amount: 13,000", { exact: true }),
    ).toBeVisible();
    await expect(notice).toBeVisible();
    await expect(amountField(filip)).toHaveValue("12000");

    await notice
      .getByRole("button", { name: "Load the current version", exact: true })
      .click();
    await expect(notice).toBeHidden();
    await expect(amountField(filip)).toHaveValue("13000");
    await hanna.context().close();
    await filip.context().close();
    await basia.context().close();
  });

  test("Anna enters a payment on a phone, is refused, and the same values work after the reason is gone", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Paper");
    const page = await openAs(browser, ANNA);
    await approve(page, "Paper");
    await expect(status(rowOf(page, "Paper"), "Approved")).toBeVisible();
    await addOpenItem("Paper");
    await openRequest(page, "Paper");
    await page.setViewportSize({ width: 360, height: 740 });

    await chooseIn(page, page.getByRole("main"), "Mark as paid");
    const dialog = page.getByRole("dialog", { name: "Mark as paid" });
    const paidOn = dialog.getByLabel(/^Payment date/);
    const method = dialog.getByRole("combobox", { name: /^Method/ });
    const note = dialog.getByRole("textbox", { name: /^Note/ });
    const confirm = dialog.getByRole("button", {
      name: "Mark as paid",
      exact: true,
    });
    await expect(paidOn).toBeVisible();
    for (const part of [dialog, paidOn, method, note, confirm]) {
      await expectInsideOfWidth(part, 360);
    }

    await confirm.click();
    await expect(
      dialog.getByText("This field is required", { exact: true }),
    ).toHaveCount(2);
    await expect(paidOn).toBeFocused();

    await paidOn.fill("2027-03-05");
    await pickMethod(page, method);
    await note.fill("Only for the accountant");
    await confirm.click();
    await expect(
      page.getByText("This request still has open items", { exact: true }),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(paidOn).toHaveValue("03/05/2027");
    await expect(note).toHaveValue("Only for the accountant");

    await removeItems("Paper");
    await confirm.click();
    await expect(dialog).toBeHidden();
    const paid = historyOn(page).nth(0);
    await expect(paid).toContainText("Paid");
    await expect(paid).toContainText("Payment date: Mar 5, 2027");
    await expect(paid).toContainText("Method: Transfer");
    await expect(paid).toContainText("Anna Owner");
    await expect(
      page.getByRole("main").getByText("Only for the accountant"),
    ).toHaveCount(0);
    await page.context().close();
  });

  for (const [timezoneId, title] of [
    ["Pacific/Kiritimati", "Stapler"],
    ["America/New_York", "Binder"],
  ] as const) {
    test(`the calendar chooses the day that was clicked on a computer in ${timezoneId}`, async ({
      browser,
    }) => {
      await approvedForAnna(browser, title);
      const page = await openAs(browser, ANNA, { timezoneId });
      const dialog = await openPayment(page, title);
      const paidOn = paymentDate(dialog);

      await paidOn.fill("2026-03-04");
      await chooseDay(page, dialog, "Wednesday, March 4, 2026");
      await expect(paidOn).toHaveValue("03/04/2026");
      await chooseDay(page, dialog, "Thursday, March 5, 2026");
      await expect(paidOn).toHaveValue("03/05/2026");

      if (timezoneId === "Pacific/Kiritimati") {
        await pickMethod(
          page,
          dialog.getByRole("combobox", { name: /^Method/ }),
        );
        await dialog
          .getByRole("button", { name: "Mark as paid", exact: true })
          .click();
        await expect(dialog).toBeHidden();
        await expect(historyOn(page).nth(0)).toContainText(
          "Payment date: Mar 5, 2026",
        );
      }
      await page.context().close();
    });
  }

  test("a day is chosen in the calendar with the keyboard only", async ({
    browser,
  }) => {
    await approvedForAnna(browser, "Folder");
    const page = await openAs(browser, ANNA);
    const dialog = await openPayment(page, "Folder");
    await page.keyboard.type("3/4/2026");

    await page.keyboard.press("Tab");
    await expect(calendarButton(dialog)).toBeFocused();
    await page.keyboard.press("Enter");
    const day = (name: string) =>
      calendarOn(page).getByRole("button", { name, exact: true });
    await expect(day("Wednesday, March 4, 2026")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(day("Thursday, March 5, 2026")).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(calendarOn(page)).toBeHidden();
    await expect(paymentDate(dialog)).toHaveValue("03/05/2026");
    await expect(calendarButton(dialog)).toBeFocused();
    await expect(dialog).toBeVisible();
    await page.context().close();
  });

  test("the code of the calendar comes with its first opening, breaks no content rule and fits a phone", async ({
    browser,
  }) => {
    await approvedForAnna(browser, "Marker");
    const scripts: Promise<string>[] = [];
    const violations: string[] = [];
    const page = await openAs(
      browser,
      ANNA,
      { viewport: { width: 360, height: 740 } },
      (opened) => {
        opened.on("response", (response) => {
          if (response.request().resourceType() === "script") {
            scripts.push(response.text());
          }
        });
        opened.on("console", (message) => {
          if (message.text().includes("Content Security Policy")) {
            violations.push(message.text());
          }
        });
      },
    );
    const scriptsWithCalendar = async () =>
      (await Promise.all(scripts)).filter((code) => code.includes("rdp-"))
        .length;
    const dialog = await openPayment(page, "Marker");
    await page.waitForLoadState("networkidle");
    expect(scripts.length).toBeGreaterThan(0);
    expect(await scriptsWithCalendar()).toBe(0);

    await calendarButton(dialog).click();

    await expect(calendarOn(page).getByRole("grid")).toBeVisible();
    expect(await scriptsWithCalendar()).toBeGreaterThan(0);
    for (const part of [
      calendarOn(page),
      calendarOn(page).getByRole("grid"),
      calendarOn(page).getByRole("button", { name: "Previous month" }),
      calendarOn(page).getByRole("button", { name: "Next month" }),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
      await expectInsideOfWidth(part, 360);
    }
    expect(violations).toEqual([]);
    await page.context().close();
  });

  test("a request waits for the head and finance until each of them approves it", async ({
    browser,
  }) => {
    await submittedByBasia(browser, "Projector", {
      amount: "12000",
      shows: "Submitted · 0 of 2",
    });
    const hanna = await openAs(browser, HANNA);
    const number = await rowOf(hanna, "Projector")
      .getByRole("link", { name: /^REQ\// })
      .innerText();
    const waitingRow = (page: Page) =>
      page
        .getByRole("table", { name: "Waiting for me" })
        .getByRole("row")
        .filter({
          has: page.getByRole("link", { name: number, exact: true }),
        });

    await hanna.goto("/en/waiting");
    await expect(waitingRow(hanna)).toContainText("Submitted · 0 of 2");
    await waitingRow(hanna)
      .getByRole("link", { name: number, exact: true })
      .click();
    await expect(heading(hanna, "Projector")).toBeVisible();
    await approveIn(hanna, hanna.getByRole("main"), "Projector", {
      item: "Approve (0 of 2)",
      amount: "12,000",
    });
    await expect(
      hanna.getByText(APPROVAL_SAVED, { exact: true }),
    ).toBeVisible();
    await hanna.goto("/en/waiting");
    await expect(
      hanna.getByRole("heading", {
        level: 1,
        name: "Waiting for me",
        exact: true,
      }),
    ).toBeVisible();
    await expect(waitingRow(hanna)).toHaveCount(0);

    const filip = await openAs(browser, FILIP);
    await filip.goto("/en/waiting");
    await expect(waitingRow(filip)).toContainText("Submitted · 1 of 2");

    const basia = await openAs(browser, BASIA);
    await basia.goto("/en/waiting");
    await expect(
      basia.getByText("Nothing is waiting for you", { exact: true }),
    ).toBeVisible();
    await hanna.context().close();
    await filip.context().close();
    await basia.context().close();
  });

  test("Anna archives a request with a reason, and finds it by the reason in the archived view", async ({
    browser,
  }) => {
    const page = await openAs(browser, ANNA);
    const number = await numberIn(rowOf(page, "Desk")).innerText();
    const dialog = await openArchiveDialog(page, "Desk");
    await dialog.getByRole("textbox", { name: /^Reason/ }).fill("Duplicate");
    await confirmArchive(dialog);
    await expect(rowOf(page, "Desk")).toHaveCount(0);

    await showArchived(page);
    const row = rowOf(page, "Desk");
    const reason = row.getByRole("cell", { name: "Duplicate", exact: true });
    await expect(reason).toBeVisible();
    await expect(numberIn(row)).toHaveText(number);

    const search = page.getByRole("searchbox", {
      name: "Search by number, title or reason",
      exact: true,
    });
    await search.fill("dupl");
    await search.press("Enter");
    await expect(page).toHaveURL(/[?&]search=dupl/);
    await expect(reason).toBeVisible();

    await numberIn(row).click();
    await expect(heading(page, "Desk")).toBeVisible();
    const main = page.getByRole("main");
    await expect(
      main.getByText("Reason: Duplicate", { exact: true }),
    ).toBeVisible();
    await expect(restoreButton(main)).toBeVisible();
    await expect(changeStatus(main)).toHaveCount(0);
    await page.context().close();
  });

  test("Anna restores it with its number and status, and only the audit log keeps the reason", async ({
    browser,
  }) => {
    const page = await openAs(browser, ANNA);
    await showArchived(page);
    const row = rowOf(page, "Desk");
    const number = await numberIn(row).innerText();

    await restoreButton(row).click();
    await expect(row).toHaveCount(0);
    await page.getByRole("button", { name: "Active", exact: true }).click();
    await expect(numberIn(row)).toHaveText(number);
    await expect(status(row, "Submitted")).toBeVisible();

    await openRequest(page, "Desk");
    const main = page.getByRole("main");
    await expect(archiveButton(main)).toBeVisible();
    await expect(changeStatus(main)).toBeVisible();
    await expect(main.getByText(/Duplicate/)).toHaveCount(0);

    const id = new URL(page.url()).pathname.split("/").at(-1);
    await page.goto(
      `/en/audit-log?action=record.archived&entityId=${encodeURIComponent(id!)}`,
    );
    const entry = page.getByRole("row").filter({ hasText: "Record archived" });
    await expect(entry).toContainText("Anna Owner");
    await expect(async () => {
      if ((await entry.getAttribute("aria-expanded")) !== "true") {
        await entry.click({ timeout: 1_000 });
      }
      await expect(entry).toHaveAttribute("aria-expanded", "true", {
        timeout: 1_000,
      });
    }).toPass({ timeout: 15_000 });
    await expect(page.getByText('"reason": "Duplicate"')).toBeVisible();
    await page.context().close();
  });

  test("a second tab that still shows the request cannot archive it again", async ({
    browser,
  }) => {
    const first = await openAs(browser, ANNA);
    const second = await first.context().newPage();
    await second.goto(REQUESTS);
    await expect(rowOf(second, "Chair")).toBeVisible();

    await confirmArchive(await openArchiveDialog(first, "Chair"));
    await expect(rowOf(first, "Chair")).toHaveCount(0);

    await confirmArchive(await openArchiveDialog(second, "Chair"));
    await expect(
      second.getByText(ALREADY_ARCHIVED, { exact: true }),
    ).toBeVisible();
    await expect(rowOf(second, "Chair")).toHaveCount(0);
    await first.context().close();
  });

  test("Basia has no Archive button, and the command refuses her when her page still has one", async ({
    browser,
  }) => {
    const page = await openAs(browser, BASIA);
    const row = rowOf(page, "Table");
    await expect(changeStatus(row)).toBeVisible();
    await expect(archiveButton(page.getByRole("main"))).toHaveCount(0);

    await setMemberRole(BASIA, "admin");
    await page.reload();
    const dialog = await openArchiveDialog(page, "Table");
    await setMemberRole(BASIA, "member");
    await confirmArchive(dialog);

    await expect(page.getByText(DENIED, { exact: true })).toBeVisible();
    await expect(archiveButton(row)).toHaveCount(0);
    await expect(status(row, "Submitted")).toBeVisible();
    await page.context().close();
  });
});
