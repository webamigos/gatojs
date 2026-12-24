import { expect, test, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../env";
import { signInThroughApi, signUp } from "../helpers";

const PROBE = "/en/tenant-probe";

const ADA = {
  name: "Ada Probe",
  email: "ada-probe@test.pl",
  password: "AdaPassword123!",
};
const BO = {
  name: "Bo Probe",
  email: "bo-probe@test.pl",
  password: "BoPassword123!",
};

type Cookies = Parameters<ReturnType<Page["context"]>["addCookies"]>[0];

interface SignedInUser {
  cookies: Cookies;
  organizationId: string;
}

let ada: SignedInUser;
let bo: SignedInUser;

async function withDb<T>(run: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    return await run(db);
  } finally {
    await db.end();
  }
}

async function onlyOrganizationOf(email: string): Promise<string> {
  const { rows } = await withDb((db) =>
    db.query<{ organization_id: string }>(
      `select m.organization_id from members m join users u on u.id = m.user_id where u.email = $1`,
      [email],
    ),
  );
  expect(rows).toHaveLength(1);
  return rows[0].organization_id;
}

async function deleteUserAndOwnedOrganizations(email: string): Promise<void> {
  await withDb(async (db) => {
    await db.query(
      `delete from organizations where id in (
         select m.organization_id from members m join users u on u.id = m.user_id
         where u.email = $1 and m.role = 'owner')`,
      [email],
    );
    await db.query(`delete from users where email = $1`, [email]);
  });
}

async function signedIn(
  page: Page,
  baseURL: string,
  user: typeof ADA,
): Promise<SignedInUser> {
  await page.context().clearCookies();
  await signInThroughApi(page, baseURL, user.email, user.password);
  return {
    cookies: await page.context().cookies(),
    organizationId: await onlyOrganizationOf(user.email),
  };
}

// WHY: while the page streams, React keeps a hidden copy outside main for a moment.
function probe(page: Page, testId: string): Locator {
  return page.getByRole("main").getByTestId(testId);
}

async function openProbeAsAda(
  page: Page,
  organizationId: string,
  actionOrganizationId: string,
): Promise<string> {
  await page.context().addCookies(ada.cookies);
  await page.goto(
    `${PROBE}?organization=${organizationId}&actionOrganization=${actionOrganizationId}`,
  );
  const renderId = await probe(page, "probe-page").getAttribute("data-render");
  expect(renderId).toMatch(/^[0-9a-f-]{36}$/);
  return renderId!;
}

async function expectRenderedAgain(
  page: Page,
  previousRenderId: string,
): Promise<void> {
  await expect(probe(page, "probe-page")).not.toHaveAttribute(
    "data-render",
    previousRenderId,
  );
  await expect(probe(page, "probe-child")).not.toHaveAttribute(
    "data-render",
    previousRenderId,
  );
}

function probeTextIn(html: string, testId: string): string | undefined {
  return new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(html)?.[1];
}

test.describe.configure({ mode: "serial" });

test.describe("the organization of a request on the overlay build", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.24" } });

  test.afterAll(async () => {
    await deleteUserAndOwnedOrganizations(ADA.email);
    await deleteUserAndOwnedOrganizations(BO.email);
  });

  test("setup: Ada and Bo sign up, each with an own organization", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await signUp(page, ADA);
    await page.context().clearCookies();
    await signUp(page, BO);

    ada = await signedIn(page, baseURL!, ADA);
    bo = await signedIn(page, baseURL!, BO);

    expect(ada.organizationId).not.toBe(bo.organizationId);
  });

  test("a page and its suspended child count the members of the own organization", async ({
    page,
  }) => {
    await openProbeAsAda(page, ada.organizationId, ada.organizationId);

    await expect(probe(page, "probe-page")).toHaveText("1");
    await expect(probe(page, "probe-child")).toHaveText("1");
  });

  test("a page and its suspended child are refused the members of another organization", async ({
    page,
  }) => {
    await openProbeAsAda(page, bo.organizationId, bo.organizationId);

    await expect(probe(page, "probe-page")).toHaveText("refused");
    await expect(probe(page, "probe-child")).toHaveText("refused");
  });

  test("an action without a wrapper gets today's check only, and the render after it still counts the own organization", async ({
    page,
  }) => {
    const firstRender = await openProbeAsAda(
      page,
      ada.organizationId,
      bo.organizationId,
    );

    await page
      .getByRole("button", { name: "Count in an action", exact: true })
      .click();

    await expect(probe(page, "probe-action")).toHaveText("1");
    await expectRenderedAgain(page, firstRender);
    await expect(probe(page, "probe-page")).toHaveText("1");
    await expect(probe(page, "probe-child")).toHaveText("1");
  });

  test("the render after an action is refused the members of another organization", async ({
    page,
  }) => {
    const firstRender = await openProbeAsAda(
      page,
      bo.organizationId,
      bo.organizationId,
    );

    await page
      .getByRole("button", { name: "Count in an action", exact: true })
      .click();

    await expect(probe(page, "probe-action")).toHaveText("1");
    await expectRenderedAgain(page, firstRender);
    await expect(probe(page, "probe-page")).toHaveText("refused");
    await expect(probe(page, "probe-child")).toHaveText("refused");
  });

  test("a wrapped action is refused another organization, and the render after it still counts the own one", async ({
    page,
  }) => {
    const firstRender = await openProbeAsAda(
      page,
      ada.organizationId,
      bo.organizationId,
    );

    await page
      .getByRole("button", { name: "Count in a scoped action", exact: true })
      .click();

    await expect(probe(page, "probe-scoped-action")).toHaveText("refused");
    await expectRenderedAgain(page, firstRender);
    await expect(probe(page, "probe-page")).toHaveText("1");
    await expect(probe(page, "probe-child")).toHaveText("1");
  });

  test("a wrapped action counts the members of the own organization", async ({
    page,
  }) => {
    await openProbeAsAda(page, ada.organizationId, ada.organizationId);

    await page
      .getByRole("button", { name: "Count in a scoped action", exact: true })
      .click();

    await expect(probe(page, "probe-scoped-action")).toHaveText("1");
  });

  test("a route handler is refused another organization only inside the wrapper", async ({
    page,
  }) => {
    await page.context().addCookies(ada.cookies);

    const unwrapped = await page.request.get(
      `${PROBE}/count?organization=${bo.organizationId}`,
    );
    const wrapped = await page.request.get(
      `${PROBE}/count?organization=${bo.organizationId}&scoped=true`,
    );
    const wrappedOwn = await page.request.get(
      `${PROBE}/count?organization=${ada.organizationId}&scoped=true`,
    );

    expect(await unwrapped.json()).toEqual({ members: "1" });
    expect(await wrapped.json()).toEqual({ members: "refused" });
    expect(await wrappedOwn.json()).toEqual({ members: "1" });
  });

  test("20 parallel page requests of two users each count their own organization", async ({
    browser,
    baseURL,
  }) => {
    const adaContext = await browser.newContext();
    const boContext = await browser.newContext();
    await adaContext.addCookies(ada.cookies);
    await boContext.addCookies(bo.cookies);

    const answers = await Promise.all(
      Array.from({ length: 20 }, async (_, index) => {
        const [context, { organizationId }] =
          index % 2 === 0 ? [adaContext, ada] : [boContext, bo];
        const response = await context.request.get(
          `${baseURL}${PROBE}?organization=${organizationId}`,
        );
        const html = await response.text();
        return `page ${probeTextIn(html, "probe-page")}, child ${probeTextIn(html, "probe-child")}`;
      }),
    );
    await adaContext.close();
    await boContext.close();

    expect(answers).toHaveLength(20);
    expect(new Set(answers)).toEqual(new Set(["page 1, child 1"]));
  });
});
