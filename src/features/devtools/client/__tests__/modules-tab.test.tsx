import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  devtoolsSnapshot,
  moduleSnapshot,
} from "../../contracts/views/__tests__/fixtures";
import type { DevtoolsSnapshot } from "../../contracts/snapshot.types";
import { messagesForLocale } from "../messages";
import { ModulesTab } from "../tabs/modules";

const SNAPSHOT_URL = "/api/gato/devtools/snapshot";
const SECRET = "super-secret-value-0123456789";

function answerWith(snapshot: DevtoolsSnapshot | number) {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) !== SNAPSHOT_URL) {
        return new Response("{}", { status: 404 });
      }
      return typeof snapshot === "number"
        ? new Response("{}", { status: snapshot })
        : new Response(JSON.stringify(snapshot), { status: 200 });
    }),
  });
}

function mount(locale: "en" | "pl" = "en") {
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

beforeEach(() => {
  vi.stubEnv("REDIS_URL", `redis://user:${SECRET}@cache.internal:6379`);
  vi.stubEnv("API_KEY_PEPPER", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ModulesTab", () => {
  it("shows the header with core, format and target", async () => {
    answerWith(devtoolsSnapshot());

    mount();

    expect(
      await screen.findByText(
        "core 0.61.4 · gatoFormat 14 · local (development)",
      ),
    ).toBeInTheDocument();
  });

  it("shows provider badges as text, never an address", async () => {
    answerWith(devtoolsSnapshot());

    const { container } = mount();

    expect(await screen.findByText("mail: console")).toBeInTheDocument();
    expect(screen.getByText("storage: local")).toBeInTheDocument();
    expect(screen.getByText("redis: not configured")).toBeInTheDocument();
    expect(container.textContent).not.toContain("cache.internal");
    expect(container.textContent).not.toContain(SECRET);
  });

  it("shows enabled and disabled modules and the project module", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot(),
          moduleSnapshot({ key: "invoices", enabled: false, version: "2.0.0" }),
          moduleSnapshot({ key: "orders", version: null, requiresCore: null }),
        ],
      }),
    );

    mount();

    expect(
      (await cardOf("uploads")).getByText("v1.2.3 · enabled"),
    ).toBeInTheDocument();
    expect(
      (await cardOf("invoices")).getByText("v2.0.0 · disabled"),
    ).toBeInTheDocument();
    expect(
      (await cardOf("orders")).getByText("project module · enabled"),
    ).toBeInTheDocument();
  });

  it("badges an incompatible module and warns about it", async () => {
    answerWith(
      devtoolsSnapshot({
        core: { version: "0.60.0", gatoFormat: 14 },
        modules: [moduleSnapshot({ compatible: false })],
        hints: [
          {
            kind: "core-too-old",
            module: "uploads",
            requiresCore: ">=0.61.0",
            core: "0.60.0",
          },
        ],
      }),
    );

    mount();

    expect(
      (await cardOf("uploads")).getByText("needs core >=0.61.0"),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("0.60.0");
  });

  it("warns about same-priority contributions with their ids", async () => {
    answerWith(
      devtoolsSnapshot({
        hints: [
          {
            kind: "same-priority-contribution",
            slot: "app.root",
            priority: 1000,
            ids: ["devtools.console", "legal.cookie-banner"],
          },
        ],
      }),
    );

    mount();

    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("devtools.console");
    expect(warning).toHaveTextContent("legal.cookie-banner");
  });

  it("lists commands, events, slots, permissions and access", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            access: "admin-only",
            commands: ["uploads.delete", "uploads.rename"],
            events: ["uploads.deleted"],
            slots: [{ slot: "app.root", id: "uploads.banner", priority: 5 }],
            permissions: [
              { key: "uploads.manage", defaultRoles: ["owner"], grantedBy: [] },
            ],
          }),
        ],
      }),
    );

    mount();

    const card = await cardOf("uploads");
    expect(card.getByText("uploads.delete")).toBeInTheDocument();
    expect(card.getByText("uploads.rename")).toBeInTheDocument();
    expect(card.getByText("uploads.deleted")).toBeInTheDocument();
    expect(card.getByText(/uploads\.banner/)).toBeInTheDocument();
    expect(card.getByText(/uploads\.manage/)).toBeInTheDocument();
    expect(card.getByText(/admin-only/)).toBeInTheDocument();
  });

  it("shows env presence as set or not set and never a value", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            env: [
              { name: "API_KEY_PEPPER", present: true },
              { name: "STORAGE_BUCKET", present: false },
            ],
          }),
        ],
      }),
    );

    const { container } = mount();

    const card = await cardOf("uploads");
    expect(card.getByText("API_KEY_PEPPER")).toBeInTheDocument();
    expect(card.getByText("STORAGE_BUCKET")).toBeInTheDocument();
    expect(card.getByText("set")).toBeInTheDocument();
    expect(card.getByText("not set")).toBeInTheDocument();
    expect(container.textContent).not.toContain(SECRET);
  });

  it("renders in Polish", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            enabled: false,
            env: [{ name: "API_KEY_PEPPER", present: false }],
          }),
        ],
      }),
    );

    mount("pl");

    const card = await cardOf("uploads");
    expect(card.getByText("v1.2.3 · wyłączony")).toBeInTheDocument();
    expect(card.getByText("nie ustawiona")).toBeInTheDocument();
    expect(screen.getByText("redis: nie skonfigurowano")).toBeInTheDocument();
  });

  it("shows an error when the snapshot cannot be loaded", async () => {
    answerWith(401);

    mount();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Could not load the snapshot",
      ),
    );
    expect(screen.queryByText("uploads")).not.toBeInTheDocument();
  });

  it("shows an error when the request itself fails", async () => {
    Object.defineProperty(window, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(async () => {
        throw new TypeError("network down");
      }),
    });

    mount();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Could not load the snapshot",
      ),
    );
  });

  it("shows the error in Polish", async () => {
    answerWith(500);

    mount("pl");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Nie udało się wczytać migawki",
      ),
    );
  });
});
