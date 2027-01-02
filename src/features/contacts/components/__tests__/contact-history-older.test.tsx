import { act, screen, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/add-entry-command", async () => ({
  addEntryCommand: (await import("./contacts-ui-fixture")).commands.addEntry,
}));
vi.mock("../../services/commands/update-entry-command", async () => ({
  updateEntryCommand: (await import("./contacts-ui-fixture")).commands
    .updateEntry,
}));
vi.mock("../../services/commands/delete-entry-command", async () => ({
  deleteEntryCommand: (await import("./contacts-ui-fixture")).commands
    .deleteEntry,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import {
  ABOUT_PERSON,
  CURSOR,
  ENTRY,
  onePage,
  openEntry,
  openHistory,
  SECOND,
  shownTexts,
  THIRD,
} from "./contact-history-fixture";
import {
  button,
  page as shownPage,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

const fetchPage =
  vi.fn<(address: string, init?: RequestInit) => Promise<Response>>();

const FIRST_PAGE = { entries: [ENTRY, SECOND], nextCursor: CURSOR };
const ALL = ["Asked for a quote", "Second entry", "Third entry"];

const older = () => screen.queryByRole("button", { name: "Show older" });

function addressOf(call: number) {
  const url = new URL(
    fetchPage.mock.calls[call]?.[0] ?? "",
    "http://localhost",
  );
  return [url.pathname, Object.fromEntries(url.searchParams)];
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  fetchPage
    .mockReset()
    .mockImplementation(async () => Response.json(onePage(THIRD)));
  vi.stubGlobal("fetch", fetchPage);
});

afterEach(() => vi.unstubAllGlobals());

describe("the older entries of a history", () => {
  it("have no button when there are none", () => {
    openHistory();

    expect(older()).toBeNull();
  });

  it("are added at the end, and the button disappears after the last page", async () => {
    const user = openHistory({ page: FIRST_PAGE });
    expect(shownTexts()).toEqual(["Asked for a quote", "Second entry"]);

    await user.click(button("Show older"));

    await screen.findByText("Third entry");
    expect(shownTexts()).toEqual(ALL);
    expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
      "Third entry",
    );
    expect(older()).toBeNull();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(addressOf(0)).toEqual([
      "/api/contacts/entries",
      {
        companyId: "0190a000-0000-7000-8000-000000000001",
        cursor: "2027-02-20T12:00:00.000Z_0190a000-0000-7000-8000-0000000000f2",
      },
    ]);
  });

  it("are asked for by the person on the page of a person", async () => {
    const user = openHistory({ about: ABOUT_PERSON, page: FIRST_PAGE });

    await user.click(button("Show older"));

    await screen.findByText("Third entry");
    expect(addressOf(0)).toEqual([
      "/api/contacts/entries",
      {
        personId: "0190a000-0000-7000-8000-0000000000e1",
        cursor: "2027-02-20T12:00:00.000Z_0190a000-0000-7000-8000-0000000000f2",
      },
    ]);
  });

  it("go on from the last loaded page", async () => {
    fetchPage.mockImplementationOnce(async () =>
      Response.json({ entries: [SECOND], nextCursor: CURSOR }),
    );
    const user = openHistory({
      page: { entries: [ENTRY], nextCursor: "first-cursor" },
    });

    await user.click(button("Show older"));
    await screen.findByText("Second entry");
    await user.click(button("Show older"));
    await screen.findByText("Third entry");

    expect(shownTexts()).toEqual(ALL);
    expect(addressOf(0)[1]).toMatchObject({ cursor: "first-cursor" });
    expect(addressOf(1)[1]).toMatchObject({ cursor: CURSOR });
    expect(older()).toBeNull();
  });

  it("show an entry once when the server gives it twice", async () => {
    fetchPage.mockImplementation(async () =>
      Response.json(onePage(SECOND, THIRD)),
    );
    const user = openHistory({ page: FIRST_PAGE });

    await user.click(button("Show older"));

    await screen.findByText("Third entry");
    expect(shownTexts()).toEqual(ALL);
  });

  it("are asked for once until the answer", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    fetchPage.mockReturnValueOnce(promise);
    const user = openHistory({ page: FIRST_PAGE });

    await user.dblClick(button("Show older"));

    expect(fetchPage).toHaveBeenCalledTimes(1);
    await act(async () => resolve(Response.json(onePage(THIRD))));
    expect(await screen.findByText("Third entry")).toBeVisible();
  });

  it.each([
    ["the connection is lost", () => Promise.reject(new Error("offline"))],
    [
      "the session is over",
      async () => Response.json({ error: "unauthorized" }, { status: 401 }),
    ],
    ["the answer has another shape", async () => Response.json({ rows: [] })],
    ["the answer is not JSON", async () => new Response("<html>")],
  ])("can be asked for again when %s", async (_name, fail) => {
    fetchPage.mockImplementationOnce(fail);
    const user = openHistory({ page: FIRST_PAGE });

    await user.click(button("Show older"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls[0]?.[0]).toEqual(expect.stringMatching(/\S/));
    expect(shownTexts()).toEqual(["Asked for a quote", "Second entry"]);

    await waitFor(() => expect(button("Show older")).toBeEnabled());
    await user.click(button("Show older"));

    expect(await screen.findByText("Third entry")).toBeVisible();
  });

  it("are dropped after an entry is deleted", async () => {
    const user = openHistory({
      page: FIRST_PAGE,
      afterRefresh: { entries: [SECOND], nextCursor: CURSOR },
    });
    await user.click(button("Show older"));
    await screen.findByText("Third entry");

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion("Delete this entry?", "Delete");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(shownTexts()).toEqual(["Second entry"]);
    expect(button("Show older")).toBeVisible();
  });

  it("are dropped after an entry is saved", async () => {
    const user = openHistory({ page: FIRST_PAGE });
    await user.click(button("Show older"));
    await screen.findByText("Third entry");

    await user.click(button("Add an entry"));
    await user.type(
      await screen.findByRole("textbox", { name: /^What happened/ }),
      "New",
    );
    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(shownTexts()).toEqual(["Asked for a quote", "Second entry"]);
    expect(button("Show older")).toBeVisible();
  });

  it("are dropped when the first page ends somewhere else, and are asked for from there", async () => {
    fetchPage.mockImplementationOnce(async () =>
      Response.json({ entries: [THIRD], nextCursor: "after-third" }),
    );
    const user = openHistory({
      page: FIRST_PAGE,
      afterRefresh: { entries: [ENTRY], nextCursor: "after-first" },
    });
    await user.click(button("Show older"));
    await screen.findByText("Third entry");

    act(() => shownPage.refresh());

    expect(shownTexts()).toEqual(["Asked for a quote"]);

    await user.click(button("Show older"));

    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
    expect(addressOf(1)[1]).toMatchObject({ cursor: "after-first" });
  });

  it("stay when the first page still ends in the same place", async () => {
    const user = openHistory({ page: FIRST_PAGE });
    await user.click(button("Show older"));
    await screen.findByText("Third entry");

    act(() => shownPage.refresh());

    expect(shownTexts()).toEqual(ALL);
    expect(older()).toBeNull();
  });
});
