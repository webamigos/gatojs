import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { messagesForLocale } from "../../messages";
import { ContextTab } from "../context";
import { installTabEnvironment, mountTab } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

afterEach(() => {
  vi.restoreAllMocks();
});

const renderStatus = (
  locale: string,
  status: "loading" | "failed" | "ready",
  snapshot: unknown,
) =>
  render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ContextTab status={status} snapshot={snapshot as never} />
    </TestIntlProvider>,
  );

const readySnapshot = {
  flags: { MULTI_ORG: true },
  modules: [{ env: [{ name: "SMTP_URL", present: true }] }],
};

const stubSnapshotFetch = (behaviour: "pending" | "reject" | "not-ok") => {
  const fetchMock = vi.fn((url: string) => {
    if (!String(url).includes("snapshot")) {
      return new Promise(() => undefined);
    }
    if (behaviour === "reject") {
      return Promise.reject(new Error("network down"));
    }
    if (behaviour === "not-ok") {
      return Promise.resolve({ ok: false, json: async () => ({}) });
    }
    return new Promise(() => undefined);
  });
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
};

describe("context tab snapshot status", () => {
  it("shows a loading line while the snapshot loads", () => {
    renderStatus("en", "loading", null);

    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the loading line in Polish", () => {
    renderStatus("pl", "loading", null);

    expect(screen.getByRole("status").textContent).toBe("Wczytywanie…");
  });

  it("shows an alert when the snapshot failed", () => {
    renderStatus("en", "failed", null);

    expect(screen.getByRole("alert").textContent).toBe(
      "Could not load the snapshot",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the failure alert in Polish", () => {
    renderStatus("pl", "failed", null);

    expect(screen.getByRole("alert").textContent).toBe(
      "Nie udało się wczytać migawki",
    );
  });

  it("shows neither line once the snapshot is ready", () => {
    renderStatus("en", "ready", readySnapshot);

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("SMTP_URL")).toBeTruthy();
  });
});

describe("context tab route status", () => {
  it("shows the loading line while the request is pending", () => {
    stubSnapshotFetch("pending");
    mountTab("context", []);

    expect(screen.getByRole("status").textContent).toBe("Loading…");
  });

  it("shows the alert after a rejected request", async () => {
    stubSnapshotFetch("reject");
    mountTab("context", []);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not load the snapshot",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the Polish alert after a failed response", async () => {
    stubSnapshotFetch("not-ok");
    mountTab("context", [], { locale: "pl" });

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Nie udało się wczytać migawki",
    );
  });
});
