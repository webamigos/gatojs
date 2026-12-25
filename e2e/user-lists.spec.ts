import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_ADMIN, E2E_DATABASE_URL } from "./env";
import { signInThroughApi, t } from "./helpers";

const LAST_PERSON = {
  name: "List Person 60",
  email: "list-person-60@example.com",
};
const FILTERED_URL = "/users?search=List+Person+60";
const NOBODY_URL = "/users?search=nobody-has-this-name";

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const ONE_YEAR_S = 31_536_000;
const ONE_DAY_S = 86_400;

const OLIVE = { name: "Olive Owner", email: "olive-lists@example.com" };
const ARLO = { name: "Arlo Admin", email: "arlo-lists@example.com" };
const MAY = { name: "May Member", email: "may-lists@example.com" };
const ZELDA = { name: "Zelda Outsider", email: "zelda-lists@example.com" };

test.describe.configure({ mode: "serial" });

function isProject(name: string): boolean {
  return test.info().project.name === name;
}

async function withDb<T>(run: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    return await run(db);
  } finally {
    await db.end();
  }
}

async function removeSixtyPeople(): Promise<void> {
  await withDb((db) =>
    db.query(`delete from users where email like 'list-person-%@example.com'`),
  );
}

async function seedSixtyPeople(): Promise<void> {
  await removeSixtyPeople();
  await withDb((db) =>
    db.query(
      `insert into users (id, name, email, email_verified, created_at, updated_at)
       select gen_random_uuid(), 'List Person ' || lpad(n::text, 2, '0'),
         'list-person-' || lpad(n::text, 2, '0') || '@example.com', true,
         now() - n * interval '1 minute', now()
       from generate_series(1, 60) n`,
    ),
  );
}

async function removeAcmeAndBeta(): Promise<void> {
  await withDb(async (db) => {
    await db.query(
      `delete from organizations where slug in ('acme-lists', 'beta-lists')`,
    );
    await db.query(`delete from users where email like '%-lists@example.com'`);
  });
}

// WHY: sign-up allows 3 calls per 10 s per IP, so the people are written to the database
// and sign in with a copy of the admin's password hash.
async function seedAcmeAndBeta(): Promise<void> {
  await removeAcmeAndBeta();
  await withDb(async (db) => {
    await db.query(
      `insert into organizations (id, name, slug, created_at) values
         (gen_random_uuid(), 'Acme', 'acme-lists', now()),
         (gen_random_uuid(), 'Beta', 'beta-lists', now())`,
    );
    const people = [
      { ...OLIVE, slug: "acme-lists", role: "owner", joined: "2026-01-01" },
      { ...ARLO, slug: "acme-lists", role: "admin", joined: "2026-02-01" },
      { ...MAY, slug: "acme-lists", role: "member", joined: "2026-03-01" },
      { ...ZELDA, slug: "beta-lists", role: "owner", joined: "2026-01-15" },
    ];
    for (const { name, email, slug, role, joined } of people) {
      await db.query(
        `insert into users (id, name, email, email_verified, created_at, updated_at)
         values (gen_random_uuid(), $1, $2, true, now(), now())`,
        [name, email],
      );
      await db.query(
        `insert into accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
         select gen_random_uuid(), person.id::text, 'credential', person.id, credential.password, now(), now()
         from users person, accounts credential
         join users administrator on administrator.id = credential.user_id
         where person.email = $1 and administrator.email = $2
           and credential.provider_id = 'credential'`,
        [email, E2E_ADMIN.email],
      );
      await db.query(
        `insert into members (id, organization_id, user_id, role, created_at)
         select gen_random_uuid(), organization.id, person.id, $3, $4::timestamp
         from organizations organization, users person
         where organization.slug = $1 and person.email = $2`,
        [slug, email, role, joined],
      );
    }
  });
}

function bodyRows(page: Page) {
  return page
    .getByRole("main")
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("cell") });
}

function searchField(page: Page) {
  return page.getByRole("main").getByRole("searchbox");
}

function cardOfTable(page: Page) {
  return page
    .getByRole("main")
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("table") });
}

function toolbarButton(page: Page, name: string) {
  return page.getByRole("main").getByRole("button", { name, exact: true });
}

async function headersInHtml(page: Page, html: string): Promise<string[]> {
  return page.evaluate(
    (text) =>
      [
        ...new DOMParser()
          .parseFromString(text, "text/html")
          .querySelectorAll("th"),
      ].map((cell) => cell.textContent.trim()),
    html,
  );
}

async function recordShownHeaders(
  page: Page,
): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const shown = new Set<string>();
    Object.assign(window, { shownHeaders: shown });
    new MutationObserver(() => {
      for (const cell of document.querySelectorAll("th")) {
        shown.add(cell.textContent.trim());
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return () =>
    page.evaluate(() => [
      ...(window as unknown as { shownHeaders: Set<string> }).shownHeaders,
    ]);
}

interface EmptyTableGeometry {
  offCentre: number;
  scrolledBy: number;
  textIsInsideCard: boolean;
}

async function measureNoResults(
  page: Page,
  scroll: "start" | "end",
): Promise<EmptyTableGeometry> {
  await expect(
    cardOfTable(page).getByText(t("common.no-results"), { exact: true }),
  ).toBeVisible();
  return cardOfTable(page).evaluate(
    (card, { message, toEnd }) => {
      let scrolledBy = 0;
      for (const element of card.querySelectorAll("*")) {
        if (/auto|scroll/.test(getComputedStyle(element).overflowX)) {
          element.scrollLeft = toEnd ? element.scrollWidth : 0;
          scrolledBy = Math.max(
            scrolledBy,
            element.scrollWidth - element.clientWidth,
          );
        }
      }
      const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        if (texts.currentNode.textContent?.trim() === message) {
          break;
        }
      }
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      const text = range.getBoundingClientRect();
      const frame = card.getBoundingClientRect();
      return {
        offCentre: Math.abs(
          (text.left + text.right) / 2 - (frame.left + frame.right) / 2,
        ),
        scrolledBy,
        textIsInsideCard:
          text.width > 0 &&
          text.left >= frame.left &&
          text.right <= frame.right,
      };
    },
    { message: t("common.no-results"), toEnd: scroll === "end" },
  );
}

test.describe("users list: MULTI_ORG=false", () => {
  test.beforeEach(() => {
    test.skip(!isProject("core-auth"), "core-auth project only");
  });

  test.beforeAll(async () => {
    if (isProject("core-auth")) {
      await seedSixtyPeople();
    }
  });

  test.afterAll(async () => {
    if (isProject("core-auth")) {
      await removeSixtyPeople();
    }
  });

  test("a search finds a person from the second page, a reload keeps it and Back shows the full list", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto("/users");
    const rows = bodyRows(page);
    const lastPerson = rows.filter({ hasText: LAST_PERSON.email });
    await expect(rows).toHaveCount(50);
    await expect(lastPerson).toHaveCount(0);

    // WHY: before hydration the search form does not reach the router, so the first Enter can be lost.
    await expect(async () => {
      await searchField(page).fill(LAST_PERSON.name);
      await searchField(page).press("Enter");
      await expect(page).toHaveURL(FILTERED_URL, { timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    await expect(rows).toHaveCount(1);
    await expect(lastPerson).toHaveCount(1);

    await page.reload();
    await expect(page).toHaveURL(FILTERED_URL);
    await expect(rows).toHaveCount(1);
    await expect(lastPerson).toHaveCount(1);
    await expect(searchField(page)).toHaveValue(LAST_PERSON.name);

    await page.goBack();
    await expect(page).toHaveURL(/\/users\??$/);
    await expect(rows).toHaveCount(50);
    await expect(lastPerson).toHaveCount(0);
    await expect(searchField(page)).toHaveValue("");
  });

  test("suspending a person from the filtered list shows the badge and keeps the address", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto(FILTERED_URL);
    const rows = bodyRows(page);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(t("users.status-active"));

    await rows
      .getByRole("button", {
        name: t("users.action-menu", { name: LAST_PERSON.name }),
      })
      .click();
    await page
      .getByRole("menuitem", { name: t("users.action-suspend") })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(t("users.suspend-reason-label")).fill("spam");
    await dialog
      .getByRole("button", { name: t("users.suspend-submit"), exact: true })
      .click();

    await expect(page.getByText(t("users.toast-suspended"))).toBeVisible();
    await expect(rows.getByText(t("users.status-suspended"))).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(LAST_PERSON.email);
    await expect(page).toHaveURL(FILTERED_URL);
  });

  test("a hidden column is not in the HTML of the server after a reload and never appears", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const email = t("users.col-email");
    const role = t("users.col-role");
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto(FILTERED_URL);
    const main = page.getByRole("main");
    const emailHeader = main.getByRole("columnheader", { name: email });
    const roleHeader = main.getByRole("columnheader", { name: role }).first();
    await expect(emailHeader).toBeVisible();

    const emailSwitch = page.getByRole("switch", { name: email, exact: true });
    // WHY: before hydration the button does not open the menu, so the first click can be lost.
    await expect(async () => {
      await toolbarButton(page, t("common.columns")).click();
      await expect(emailSwitch).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await emailSwitch.click();
    await expect(emailHeader).toHaveCount(0);

    const shownHeaders = await recordShownHeaders(page);
    const response = await page.reload();
    await expect(roleHeader).toBeVisible();
    await page.waitForLoadState("networkidle");

    const sent = await headersInHtml(page, await response!.text());
    expect(sent.length).toBeGreaterThan(2);
    expect(sent).not.toContain(email);
    const shown = await shownHeaders();
    expect(shown.length).toBeGreaterThan(2);
    expect(shown).not.toContain(email);
    await expect(emailHeader).toHaveCount(0);

    const cookies = (await page.context().cookies()).filter(
      ({ name }) => name === "data-table-columns-users",
    );
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({
      value: "%7B%22email%22%3Afalse%7D",
      path: "/",
      sameSite: "Lax",
    });
    const lifetime = cookies[0].expires - Date.now() / 1000;
    expect(Math.abs(lifetime - ONE_YEAR_S)).toBeLessThan(ONE_DAY_S);
  });

  test("the card around the table is as round as the region with the focus ring", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.goto(FILTERED_URL);

    await expect(
      page.getByRole("region", { name: t("users.title"), exact: true }),
    ).toHaveCSS("border-radius", "16px");
    await expect(cardOfTable(page)).toHaveCSS("border-radius", "16px");
  });

  for (const [device, viewport, height] of [
    ["phone", PHONE, 44],
    ["desktop", DESKTOP, 28],
  ] as const) {
    test(`the buttons above the list are ${height} px high on a ${device}`, async ({
      page,
      baseURL,
    }) => {
      await signInThroughApi(
        page,
        baseURL!,
        E2E_ADMIN.email,
        E2E_ADMIN.password,
      );
      await page.setViewportSize(viewport);
      await page.goto(FILTERED_URL);

      for (const name of [
        t("users.filter-status-all"),
        t("users.filter-status-suspended"),
        t("common.columns"),
      ]) {
        const button = toolbarButton(page, name);
        await expect(button).toBeVisible();
        expect((await button.boundingBox())?.height, name).toBeCloseTo(
          height,
          1,
        );
      }
    });
  }

  test("on a phone the text of an empty list is in the middle of the card, also when the table is scrolled", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.setViewportSize(PHONE);
    await page.goto(NOBODY_URL);

    for (const scroll of ["start", "end"] as const) {
      const measured = await measureNoResults(page, scroll);
      expect(measured.scrolledBy, scroll).toBeGreaterThan(10);
      expect(measured.offCentre, scroll).toBeLessThanOrEqual(1);
      expect(measured.textIsInsideCard, scroll).toBe(true);
    }
  });

  test("on a desktop the text of an empty list is in the middle of a table that does not scroll", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);
    await page.setViewportSize(DESKTOP);
    await page.goto(NOBODY_URL);

    const measured = await measureNoResults(page, "end");
    expect(measured.scrolledBy).toBe(0);
    expect(measured.offCentre).toBeLessThanOrEqual(1);
    expect(measured.textIsInsideCard).toBe(true);
  });
});

test.describe("members list: MULTI_ORG=true", () => {
  test.beforeEach(() => {
    test.skip(!isProject("multi-org"), "multi-org project only");
  });

  test.beforeAll(async () => {
    if (isProject("multi-org")) {
      await seedAcmeAndBeta();
    }
  });

  test.afterAll(async () => {
    if (isProject("multi-org")) {
      await removeAcmeAndBeta();
    }
  });

  test("the owner of Acme finds May of Acme and gets no results for Zelda of Beta", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, OLIVE.email, E2E_ADMIN.password);
    const rows = bodyRows(page);

    await page.goto("/users?search=May+Member");
    await expect(
      page.getByRole("heading", { name: "Acme", exact: true }),
    ).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(MAY.email);

    await page.goto("/users?search=Zelda+Outsider");
    await expect(
      page
        .getByRole("main")
        .getByRole("cell", { name: t("common.no-results"), exact: true }),
    ).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(searchField(page)).toHaveValue(ZELDA.name);
    await expect(page.getByText(ZELDA.email)).toHaveCount(0);
  });

  for (const query of ["sortBy=organizationRole", "page=99999"]) {
    test(`an admin of Acme opens the members with ${query} and gets the three members of Acme only`, async ({
      page,
      baseURL,
    }) => {
      await signInThroughApi(page, baseURL!, ARLO.email, E2E_ADMIN.password);

      const response = await page.goto(`/users?${query}`);

      expect(response?.status()).toBe(200);
      await expect(bodyRows(page)).toContainText([
        OLIVE.email,
        ARLO.email,
        MAY.email,
      ]);
      await expect(bodyRows(page)).toHaveCount(3);
      await expect(
        page
          .getByRole("main")
          .getByText(t("common.table.range", { from: 1, to: 3, total: 3 }), {
            exact: true,
          }),
      ).toBeVisible();
      const html = await (await page.request.get(`/users?${query}`)).text();
      expect(html).toContain(MAY.email);
      expect(html).not.toContain(ZELDA.email);
    });
  }

  test("cancelling invitations with the keyboard moves the focus to the next one and then to the title of the card", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await withDb((db) =>
      db.query(
        `insert into invitations (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
         select gen_random_uuid(), organization.id, invited.email, 'member', 'pending',
           now() + interval '1 day', now(), inviter.id
         from organizations organization, users inviter,
           (values ('invited-one@example.com'), ('invited-two@example.com')) invited(email)
         where organization.slug = 'acme-lists' and inviter.email = $1`,
        [OLIVE.email],
      ),
    );
    await signInThroughApi(page, baseURL!, OLIVE.email, E2E_ADMIN.password);
    await page.goto("/users");
    const cancelOf = (email: string) =>
      page.getByRole("button", {
        name: t("organizations.invitation-cancel-for", { email }),
      });
    const first = cancelOf("invited-one@example.com");
    const second = cancelOf("invited-two@example.com");
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await page.waitForLoadState("networkidle");

    await first.press("Enter");
    await expect(first).toHaveCount(0);
    await expect(second).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(second).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: t("organizations.invite-title"),
      }),
    ).toBeFocused();
  });
});
