import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  devtoolsSnapshot,
  moduleSnapshot,
} from "../../contracts/views/__tests__/fixtures";
import type { DevtoolsSnapshot } from "../../contracts/snapshot.types";
import { messagesForLocale } from "../messages";
import { ModulesTab } from "../tabs/modules";

function answerWith(snapshot: DevtoolsSnapshot) {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(
      async () => new Response(JSON.stringify(snapshot), { status: 200 }),
    ),
  });
}

function mount(locale: "en" | "pl") {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ModulesTab />
    </TestIntlProvider>,
  );
}

const cardOf = async (key: string) => {
  const title = await screen.findByText(key);
  const card = title.closest("li");
  if (card === null) {
    throw new Error(`no list item around ${key}`);
  }
  return within(card);
};

const richModule = () =>
  moduleSnapshot({
    key: "orders",
    routePrefixes: ["/orders", "/api/orders"],
    navIds: ["orders.list", "orders.new"],
    subscribes: [
      { event: "invoices.paid", id: "orders.mark-paid" },
      { event: "users.removed", id: "orders.anonymize" },
    ],
  });

const bareModule = () =>
  moduleSnapshot({
    key: "bare",
    routePrefixes: [],
    navIds: [],
    subscribes: [],
  });

beforeEach(() => {
  answerWith(devtoolsSnapshot({ modules: [richModule(), bareModule()] }));
});

describe("ModulesTab routing and subscribers", () => {
  it("lists route prefixes, nav ids and subscribers under English headings", async () => {
    mount("en");

    const card = await cardOf("orders");

    expect(card.getByText("Route prefixes")).toBeInTheDocument();
    expect(card.getByText("/orders")).toBeInTheDocument();
    expect(card.getByText("/api/orders")).toBeInTheDocument();
    expect(card.getByText("Navigation")).toBeInTheDocument();
    expect(card.getByText("orders.list")).toBeInTheDocument();
    expect(card.getByText("orders.new")).toBeInTheDocument();
    expect(card.getByText("Subscribers")).toBeInTheDocument();
  });

  it("lists route prefixes, nav ids and subscribers under Polish headings", async () => {
    mount("pl");

    const card = await cardOf("orders");

    expect(card.getByText("Prefiksy tras")).toBeInTheDocument();
    expect(card.getByText("Nawigacja")).toBeInTheDocument();
    expect(card.getByText("Subskrybenci")).toBeInTheDocument();
    expect(card.getByText("/orders")).toBeInTheDocument();
    expect(card.getByText("orders.list")).toBeInTheDocument();
  });

  it("shows each subscriber together with the event it listens to", async () => {
    mount("en");

    const card = await cardOf("orders");

    const paid = card.getByText(/invoices\.paid/);
    expect(paid.textContent).toContain("orders.mark-paid");
    const removed = card.getByText(/users\.removed/);
    expect(removed.textContent).toContain("orders.anonymize");
    expect(paid).not.toBe(removed);
  });

  it("omits the three sections for a module that has none of them", async () => {
    mount("en");

    const card = await cardOf("bare");

    expect(card.queryByText("Route prefixes")).not.toBeInTheDocument();
    expect(card.queryByText("Navigation")).not.toBeInTheDocument();
    expect(card.queryByText("Subscribers")).not.toBeInTheDocument();
  });

  it("omits the three sections in Polish for a module that has none of them", async () => {
    mount("pl");

    const card = await cardOf("bare");

    expect(card.queryByText("Prefiksy tras")).not.toBeInTheDocument();
    expect(card.queryByText("Nawigacja")).not.toBeInTheDocument();
    expect(card.queryByText("Subskrybenci")).not.toBeInTheDocument();
  });

  it("shows only the sections that have content", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            key: "solo",
            routePrefixes: ["/solo"],
            navIds: [],
            subscribes: [],
          }),
        ],
      }),
    );

    mount("en");

    const card = await cardOf("solo");
    expect(card.getByText("Route prefixes")).toBeInTheDocument();
    expect(card.queryByText("Navigation")).not.toBeInTheDocument();
    expect(card.queryByText("Subscribers")).not.toBeInTheDocument();
  });
});
