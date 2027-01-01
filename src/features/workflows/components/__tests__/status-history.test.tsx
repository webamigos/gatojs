import { render, screen, within } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
  return {
    state: {
      locale: "en" as "en" | "pl",
      timezone: "America/New_York",
      read: (async () => null) as (
        key: string,
        recordId: string,
      ) => Promise<unknown>,
    },
  };
});

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", () => ({
  getLocale: async () => state.locale,
  getTranslations: async (
    argument?: string | { namespace?: string; locale?: string },
  ) =>
    createTranslator({
      locale: state.locale,
      messages: workflowMessages[state.locale] as unknown as Record<
        string,
        never
      >,
      namespace: (typeof argument === "string"
        ? argument
        : argument?.namespace) as never,
    }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => ({
    userId: "01a27925-0900-7000-8000-0000000000a1",
    organizationId: "01a27925-0900-7000-8000-00000000000a",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: state.timezone,
  }),
}));
vi.mock("../../services/queries/status-history-query", () => ({
  getStatusHistoryQuery: ({ key }: { key: string }, recordId: string) =>
    state.read(key, recordId),
}));

import { TestIntlProvider } from "@/test/intl";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import type {
  StatusHistory as History,
  StatusHistoryRow,
} from "../../contracts/status-view.types";
import { StatusHistory } from "../status-history";
import { workflowMessages } from "./workflow-messages";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const cancelled: StatusHistoryRow = {
  id: "01a27925-0900-7000-8000-0000000000e1",
  transition: "cancel",
  fromStatus: "submitted",
  toStatus: "cancelled",
  reason: "Duplicate",
  createdAt: new Date("2027-01-05T15:00:00.000Z"),
  actor: { kind: "user", name: "Anna" },
  support: false,
};

function store(history: Partial<History>): void {
  state.read = async (key, recordId) =>
    key === "requests.sample" && recordId === RECORD_ID
      ? { rows: [], limited: false, ...history }
      : Promise.reject(new Error(`asked for ${key} ${recordId}`));
}

async function renderHistory() {
  const element = await StatusHistory({
    workflow: requestWorkflow,
    recordId: RECORD_ID,
  });
  return render(
    <TestIntlProvider
      locale={state.locale}
      messages={workflowMessages[state.locale]}
    >
      {element}
    </TestIntlProvider>,
  );
}

async function renderRow(
  overrides: Partial<StatusHistoryRow> = {},
): Promise<HTMLElement> {
  store({ rows: [{ ...cancelled, ...overrides }] });
  const { container } = await renderHistory();
  const [row, ...others] = rowsOf(container);
  expect(others).toEqual([]);
  if (row === undefined) {
    throw new Error("the history has no row");
  }
  return row;
}

function rowsOf(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll("time")].map((time) => {
    const row = time.closest<HTMLElement>("li, tr");
    if (row === null) {
      throw new Error("a change must be an item of a list or a row of a table");
    }
    return row;
  });
}

function emptyElementsOf(row: HTMLElement): Element[] {
  return [...row.querySelectorAll(":empty")].filter(
    (element) => element instanceof HTMLElement,
  );
}

beforeEach(() => {
  state.locale = "en";
  state.timezone = "America/New_York";
});

describe("a row of the history", () => {
  it("shows the time of the organization, both statuses, the person and the reason", async () => {
    const row = await renderRow();

    expect(row.querySelector("time")).toHaveTextContent(/^1\/5\/27, 10:00 AM$/);
    expect(row.querySelector("time")).toHaveAttribute(
      "datetime",
      "2027-01-05T15:00:00.000Z",
    );
    expect(row).toHaveTextContent(/Submitted.*Cancelled/);
    expect(row).toHaveTextContent("Anna");
    expect(row).toHaveTextContent("Duplicate");
    expect(row).not.toHaveTextContent("Support");
    expect(row).not.toHaveTextContent("Created");
  });

  it("follows the language and the time zone", async () => {
    state.locale = "pl";
    state.timezone = "Europe/Warsaw";

    const row = await renderRow();

    expect(row.querySelector("time")).toHaveTextContent(/^5\.01\.2027, 16:00$/);
    expect(row).toHaveTextContent(/Złożony.*Anulowany/);
  });

  it.each([
    ["en", "changed to", /Submitted\s*changed to Cancelled/],
    ["pl", "zmieniono na", /Złożony\s*zmieniono na Anulowany/],
  ] as const)(
    "tells a screen reader in %s that the status %s another one",
    async (locale, words, sentence) => {
      state.locale = locale;

      const row = await renderRow();

      expect(row).toHaveTextContent(sentence);
      expect(
        within(row).getByText(words).closest("[aria-hidden='true']"),
      ).toBeNull();
    },
  );

  it("separates the words of a new record from its status", async () => {
    const row = await renderRow({
      transition: null,
      fromStatus: null,
      toStatus: "submitted",
    });

    expect(row).toHaveTextContent(/Created Submitted/);
    expect(row).not.toHaveTextContent("changed to");
  });

  it("has no empty element without a reason", async () => {
    const row = await renderRow({ reason: null });

    expect(row).toHaveTextContent("Anna");
    expect(emptyElementsOf(row)).toEqual([]);
  });

  it("has no empty element without a name", async () => {
    const row = await renderRow({ actor: { kind: "support" }, support: true });

    expect(row).toHaveTextContent("Duplicate");
    expect(emptyElementsOf(row)).toEqual([]);
  });

  it("shows the badges of the statuses", async () => {
    const row = await renderRow();

    expect(within(row).getByText("Submitted")).toHaveAttribute(
      "data-variant",
      "info",
    );
    expect(within(row).getByText("Cancelled")).toHaveAttribute(
      "data-variant",
      "destructive",
    );
  });

  it.each([
    ["en", "Created"],
    ["pl", "Utworzono"],
  ] as const)(
    "says in %s that the record was created",
    async (locale, created) => {
      state.locale = locale;

      const row = await renderRow({
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        reason: null,
      });

      expect(row).toHaveTextContent(created);
      expect(row).not.toHaveTextContent("null");
    },
  );

  it("shows a status that is no longer declared with its raw name", async () => {
    const row = await renderRow({ fromStatus: "old", toStatus: "constructor" });

    expect(row).toHaveTextContent(/old.*constructor/);
  });

  it("shows markup in a reason as text", async () => {
    const row = await renderRow({ reason: "<b>Duplicate</b>" });

    expect(row).toHaveTextContent("<b>Duplicate</b>");
    expect(row.querySelector("b")).toBeNull();
  });
});

describe("the kept values of a row", () => {
  it("are under the change, each with its label, in the order of the query", async () => {
    const row = await renderRow({
      reason: null,
      values: [
        { label: "Payment date", text: "Mar 5, 2027" },
        { label: "Method", text: "Transfer" },
      ],
    });

    expect(row).toHaveTextContent(
      /Submitted.*Cancelled.*Anna.*Payment date: Mar 5, 2027.*Method: Transfer/,
    );
    expect(emptyElementsOf(row)).toEqual([]);
  });

  it("are next to the reason and do not replace it", async () => {
    const row = await renderRow({
      values: [{ label: "Method", text: "Transfer" }],
    });

    expect(row).toHaveTextContent("Duplicate");
    expect(row).toHaveTextContent("Method: Transfer");
  });

  it("show markup in a label and in a value as text", async () => {
    const row = await renderRow({
      values: [{ label: "<i>note</i>", text: "<b>x</b>" }],
    });

    expect(row).toHaveTextContent("<i>note</i>: <b>x</b>");
    expect(row.querySelector("b, i")).toBeNull();
  });

  it("show two values with one label", async () => {
    const row = await renderRow({
      values: [
        { label: "Account", text: "A1" },
        { label: "Account", text: "B2" },
      ],
    });

    expect(row).toHaveTextContent(/Account: A1.*Account: B2/);
  });

  it("belong only to their own row", async () => {
    store({
      rows: [
        { ...cancelled, values: [{ label: "Method", text: "Transfer" }] },
        { ...cancelled, id: "01a27925-0900-7000-8000-0000000000e0" },
      ],
    });

    const { container } = await renderHistory();
    const [first, second] = rowsOf(container);

    expect(first).toHaveTextContent("Method: Transfer");
    expect(second).not.toHaveTextContent("Method");
  });
});

const approval: Partial<StatusHistoryRow> = {
  transition: "approve",
  fromStatus: "submitted",
  toStatus: "submitted",
  reason: null,
  actor: { kind: "user", name: "Head" },
};

describe("an approval that did not change the status", () => {
  it.each([
    ["en", "Approval given: Approve"],
    ["pl", "Zatwierdzenie: Zatwierdź"],
  ] as const)(
    "is in %s an approval by a person and not a change",
    async (locale, text) => {
      state.locale = locale;

      const row = await renderRow(approval);

      expect(row).toHaveTextContent(text);
      expect(row).toHaveTextContent("Head");
      expect(row).not.toHaveTextContent(/Submitted|Złożony/);
      expect(row).not.toHaveTextContent(/changed to|zmieniono na/);
      expect(row).not.toHaveTextContent(/Created|Utworzono/);
      expect(emptyElementsOf(row)).toEqual([]);
    },
  );

  it.each(["countersign", "constructor", "toString", "__proto__", "<b>x</b>"])(
    "shows the raw name of the removed transition %s",
    async (transition) => {
      const row = await renderRow({ ...approval, transition });

      expect(row).toHaveTextContent(`Approval given: ${transition}`);
      expect(row.querySelector("b")).toBeNull();
    },
  );

  it("keeps its time, its reason and the support badge", async () => {
    const row = await renderRow({
      ...approval,
      reason: "Checked with the supplier",
      support: true,
    });

    expect(row.querySelector("time")).toHaveTextContent(/^1\/5\/27, 10:00 AM$/);
    expect(row).toHaveTextContent("Checked with the supplier");
    expect(within(row).getAllByText("Support")).toHaveLength(1);
  });

  it("stays after the account of the person was deleted", async () => {
    const row = await renderRow({ ...approval, actor: { kind: "deleted" } });

    expect(row).toHaveTextContent("Approval given: Approve");
    expect(row).toHaveTextContent("Deleted account");
  });

  it("does not change the row of the last approval", async () => {
    const row = await renderRow({ ...approval, toStatus: "approved" });

    expect(row).toHaveTextContent(/Submitted\s*changed to Approved/);
    expect(row).not.toHaveTextContent("Approval given");
  });
});

describe("the actor of a row", () => {
  it.each([
    ["en", { kind: "deleted" }, "Deleted account"],
    ["pl", { kind: "deleted" }, "Usunięte konto"],
    ["en", { kind: "system" }, "System"],
    ["pl", { kind: "system" }, "System"],
    ["en", { kind: "external" }, "Customer, through a link"],
    ["pl", { kind: "external" }, "Klient przez link"],
  ] as const)("is in %s for %o: %s", async (locale, actor, text) => {
    state.locale = locale;

    const row = await renderRow({ actor });

    expect(row).toHaveTextContent(text);
    expect(row).not.toHaveTextContent(/Support|Wsparcie/);
  });

  it.each([
    ["en", "Support"],
    ["pl", "Wsparcie"],
  ] as const)(
    "is only the support badge in %s for a change in service mode",
    async (locale, badge) => {
      state.locale = locale;

      const row = await renderRow({
        actor: { kind: "support" },
        support: true,
      });

      expect(within(row).getAllByText(badge)).toHaveLength(1);
      expect(row).not.toHaveTextContent(
        /Anna|System|Deleted account|Usunięte konto/,
      );
    },
  );

  it.each([
    ["the account", { kind: "user", name: "Anna" }, "Anna"],
    ["the system", { kind: "system" }, "System"],
    ["a deleted account", { kind: "deleted" }, "Deleted account"],
  ] as const)(
    "is %s next to the support badge when support took part",
    async (_who, actor, text) => {
      const row = await renderRow({ actor, support: true });

      expect(row).toHaveTextContent(text);
      expect(within(row).getAllByText("Support")).toHaveLength(1);
    },
  );
});

describe("an imported row", () => {
  const imported: Partial<StatusHistoryRow> = {
    actor: { kind: "system" },
    createdAt: new Date("2020-01-05T15:00:00.000Z"),
    imported: { author: "J. Smith" },
  };

  it.each([
    ["en", "Imported", "1/5/20, 10:00 AM"],
    ["pl", "Import", "5.01.2020, 10:00"],
  ] as const)(
    "shows in %s the old author, the badge %s and the old date",
    async (locale, badge, date) => {
      state.locale = locale;

      const row = await renderRow(imported);

      expect(within(row).getByText("J. Smith")).toBeInTheDocument();
      expect(within(row).getByText(badge)).toHaveAttribute(
        "data-slot",
        "badge",
      );
      expect(row.querySelector("time")).toHaveTextContent(date);
      expect(row).not.toHaveTextContent("System");
      expect(row).toHaveTextContent("Duplicate");
    },
  );

  it.each([
    ["en", "Unknown author"],
    ["pl", "Nieznany autor"],
  ] as const)(
    "says in %s that the author is not known: %s",
    async (locale, text) => {
      state.locale = locale;

      const row = await renderRow({ ...imported, imported: { author: null } });

      expect(within(row).getByText(text)).toBeInTheDocument();
      expect(row).not.toHaveTextContent("System");
      expect(emptyElementsOf(row)).toEqual([]);
    },
  );

  it("shows markup in the name of the author as text", async () => {
    const row = await renderRow({
      ...imported,
      imported: { author: "<b>J. Smith</b>" },
    });

    expect(row).toHaveTextContent("<b>J. Smith</b>");
    expect(row.querySelector("b")).toBeNull();
  });

  it("does not mark the next row, which was made in the app", async () => {
    store({
      rows: [
        cancelled,
        {
          ...cancelled,
          ...imported,
          id: "01a27925-0900-7000-8000-0000000000e0",
        },
      ],
    });

    const { container } = await renderHistory();
    const [native, old] = rowsOf(container);

    expect(native).toHaveTextContent("Anna");
    expect(native).not.toHaveTextContent("Imported");
    expect(old).toHaveTextContent("Imported");
  });
});

describe("the list of changes", () => {
  it("keeps the order of the query", async () => {
    store({
      rows: [
        cancelled,
        {
          ...cancelled,
          id: "01a27925-0900-7000-8000-0000000000e0",
          reason: "Earlier",
        },
      ],
    });

    const { container } = await renderHistory();
    const [first, second, ...others] = rowsOf(container);

    expect(first).toHaveTextContent("Duplicate");
    expect(second).toHaveTextContent("Earlier");
    expect(others).toEqual([]);
    expect(
      screen.queryByRole("list") ?? screen.queryByRole("table"),
    ).toBeInTheDocument();
  });

  it.each([
    ["en", "No history yet"],
    ["pl", "Brak historii"],
  ] as const)("says in %s that it is empty", async (locale, text) => {
    state.locale = locale;
    store({ rows: [] });

    const { container } = await renderHistory();

    expect(container).toHaveTextContent(text);
    expect(rowsOf(container)).toEqual([]);
  });

  it.each([
    ["en", "The last 100 changes are shown"],
    ["pl", "Pokazano ostatnie 100 zmian"],
  ] as const)("says in %s that it is limited", async (locale, text) => {
    state.locale = locale;
    store({ rows: [cancelled], limited: true });

    const { container } = await renderHistory();

    expect(container).toHaveTextContent(text);
  });

  it("does not mention a limit or an empty history when it is complete", async () => {
    store({ rows: [cancelled], limited: false });

    const { container } = await renderHistory();

    expect(container).not.toHaveTextContent("The last 100 changes are shown");
    expect(container).not.toHaveTextContent("No history yet");
  });

  it("does not hide a refusal of the query", async () => {
    state.read = async () => {
      throw new Error("NEXT_NOT_FOUND");
    };

    await expect(renderHistory()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
