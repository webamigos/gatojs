import { createElement, Fragment } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);
vi.mock(
  "@/shared/components/archive/archive-button",
  async (importOriginal) => {
    const { ArchiveButton } =
      await importOriginal<
        typeof import("@/shared/components/archive/archive-button")
      >();
    type Props = Parameters<typeof ArchiveButton>[0];
    return {
      ArchiveButton: (props: Props) =>
        createElement(
          Fragment,
          null,
          createElement(ArchiveButton, props),
          createElement(
            "output",
            { "aria-label": `Question about ${props.recordLabel}` },
            `${props.reason}: ${props.description ?? "the general text"}`,
          ),
        ),
    };
  },
);

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import RequestsPage from "@/app/[locale]/(app)/requests/page";
import { prisma } from "@/shared/lib/prisma";
import { seedArchive, seedItem } from "./archive-fixture";
import { shownPage, within, type Shown } from "./page-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;
let desk: string;
let lamp: string;

async function openList(input: Record<string, string> = {}): Promise<Shown> {
  return shownPage(
    await RequestsPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve(input),
    }),
  );
}

async function openRequest(id: string, locale = "en"): Promise<Shown> {
  return shownPage(
    await RequestPage({ params: Promise.resolve({ locale, id }) }),
  );
}

function buttonNames(page: Shown): (string | null)[] {
  return page
    .queryAllByRole("button", {
      name: /^(Archive:|Restore:|Change status)/,
    })
    .map(
      (element: HTMLElement) =>
        element.getAttribute("aria-label") ?? element.textContent,
    );
}

function classesUpToTheRoot(element: HTMLElement): string {
  const classes: string[] = [];
  let shown: HTMLElement | null = element;
  while (shown !== null) {
    classes.push(shown.className);
    shown = shown.parentElement;
  }
  return classes.join(" ");
}

beforeEach(async () => {
  world = await createWorld();
  desk = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    title: "Desk",
    createdById: world.anna.id,
  });
  lamp = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/2/01/2027",
    title: "Lamp",
    createdById: world.anna.id,
  });
  await seedArchive(lamp, {
    archivedAt: "2028-03-14T12:00:00.000Z",
    archivedById: world.anna.id,
    reason: "Duplicate",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of requests and its archive", () => {
  it("offers Archive for an active request and shows no reason", async () => {
    await signInAs(world.anna, world.orgA);

    const list = await openList();

    expect(list.queryByText("Lamp")).toBeNull();
    expect(list.queryByRole("columnheader", { name: "Reason" })).toBeNull();
    expect(buttonNames(list)).toEqual(
      expect.arrayContaining(["Archive: REQ/1/01/2027"]),
    );
    expect(buttonNames(list)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^Restore:/)]),
    );
  });

  it("shows the reason in the archive and offers only Restore", async () => {
    await signInAs(world.anna, world.orgA);

    const list = await openList({ archived: "true" });

    expect(list.queryByText("Desk")).toBeNull();
    const row = within(list.getByRole("row", { name: /Lamp/ }));
    expect(row.getByText("Duplicate")).toBeDefined();
    expect(list.getByRole("columnheader", { name: "Reason" })).toBeDefined();
    expect(buttonNames(list)).toEqual(["Restore: REQ/2/01/2027"]);
  });

  it.each<Record<string, string>>([{}, { archived: "true" }])(
    "offers no Archive and no Restore to a member without the permission for %j",
    async (input) => {
      await signInAs(world.basia, world.orgA);

      const list = await openList(input);

      expect(list.getAllByRole("row")).toHaveLength(2);
      expect(
        list.queryAllByRole("button", { name: /^(Archive|Restore):/ }),
      ).toEqual([]);
    },
  );

  it("can be left for the archive when nothing is active", async () => {
    await seedArchive(desk, {
      archivedAt: "2028-03-14T12:00:00.000Z",
      archivedById: world.anna.id,
    });
    await signInAs(world.anna, world.orgA);

    const list = await openList();

    expect(list.getByRole("button", { name: "Archived" })).toBeDefined();
  });
});

describe("the question before a request with items is archived", () => {
  beforeEach(async () => {
    const item = { organizationId: world.orgA, requestId: desk };
    await seedItem({ ...item, title: "Cable" });
    await seedItem({ ...item, title: "Lamp" });
    await seedItem({ ...item, title: "Screen" });
    await seedItem({
      ...item,
      title: "Old chair",
      archivedAt: new Date("2027-01-04T10:00:00.000Z"),
      archivedById: world.basia.id,
    });
    await seedRequest({
      organizationId: world.orgA,
      number: "REQ/3/01/2027",
      title: "Chair",
    });
    await signInAs(world.anna, world.orgA);
  });

  it("counts its open items in the list", async () => {
    const list = await openList();

    expect(
      list.getByRole("status", { name: "Question about REQ/1/01/2027" })
        .textContent,
    ).toBe("optional: 3 open items are archived too");
    expect(
      list.getByRole("status", { name: "Question about REQ/3/01/2027" })
        .textContent,
    ).toBe("optional: the general text");
  });

  it("counts its open items on its page", async () => {
    const page = await openRequest(desk);

    expect(
      page.getByRole("status", { name: "Question about REQ/1/01/2027" })
        .textContent,
    ).toBe("optional: 3 open items are archived too");
  });
});

describe("the page of an archived request", () => {
  it("shows the date and the reason, and offers only Restore", async () => {
    await signInAs(world.anna, world.orgA);

    const page = await openRequest(lamp);

    expect(page.getAllByText(/3\/14\/28/)).toHaveLength(1);
    expect(page.getAllByText(/Duplicate/)).toHaveLength(1);
    expect(page.getAllByText(/Lamp/)).not.toEqual([]);
    expect(page.getByText("Draft")).toBeDefined();
    expect(buttonNames(page)).toEqual(["Restore: REQ/2/01/2027"]);
    expect(page.queryByRole("textbox")).toBeNull();
    expect(page.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it.each([
    ["en", /^Archived on 3\/13\/28, 10:30\sPM$/],
    ["pl", /^Archived on 13\.03\.2028, 22:30$/],
  ])(
    "shows the time of the organization in the format of the page in %s",
    async (locale, text) => {
      await prisma.organization.update({
        where: { id: world.orgA },
        data: { timezone: "America/New_York" },
      });
      await seedArchive(lamp, {
        archivedAt: "2028-03-14T02:30:00.000Z",
        archivedById: world.anna.id,
      });
      await signInAs(world.anna, world.orgA);

      const page = await openRequest(lamp, locale);

      expect(page.getAllByText(text)).toHaveLength(1);
    },
  );

  it("shows the date and no empty reason without one", async () => {
    await seedArchive(lamp, {
      archivedAt: "2028-03-14T12:00:00.000Z",
      archivedById: world.anna.id,
    });
    await signInAs(world.anna, world.orgA);

    const page = await openRequest(lamp);

    expect(page.getAllByText(/3\/14\/28/)).toHaveLength(1);
    expect(page.queryByText(/null|undefined/)).toBeNull();
    expect(buttonNames(page)).toEqual(["Restore: REQ/2/01/2027"]);
  });

  it("shows a reason that looks like HTML as text, and wraps it", async () => {
    await seedArchive(lamp, {
      archivedAt: "2028-03-14T12:00:00.000Z",
      archivedById: world.anna.id,
      reason: "<b>x</b>",
    });
    await signInAs(world.anna, world.orgA);

    const page = await openRequest(lamp);

    expect(classesUpToTheRoot(page.getByText(/<b>x<\/b>/))).toMatch(
      /(^|\s)(wrap-anywhere|break-all)(\s|$)/,
    );
  });

  it("offers no Restore to a member without the permission", async () => {
    await signInAs(world.basia, world.orgA);

    const page = await openRequest(lamp);

    expect(page.getAllByText(/3\/14\/28/)).toHaveLength(1);
    expect(buttonNames(page)).toEqual([]);
    expect(page.queryByRole("textbox")).toBeNull();
  });
});

describe("the page of an active request", () => {
  it("offers Archive next to the status menu and the form, without a notice", async () => {
    await signInAs(world.anna, world.orgA);

    const page = await openRequest(desk);

    expect(buttonNames(page).toSorted()).toEqual([
      "Archive: REQ/1/01/2027",
      "Change status: REQ/1/01/2027",
    ]);
    expect(page.getByRole("textbox", { name: "Title" })).toBeDefined();
    expect(page.queryByText(/3\/14\/28/)).toBeNull();
  });

  it("offers no Archive to a member without the permission", async () => {
    await signInAs(world.basia, world.orgA);

    const page = await openRequest(desk);

    expect(buttonNames(page)).toEqual(["Change status: REQ/1/01/2027"]);
  });
});
