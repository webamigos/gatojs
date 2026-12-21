import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  devtoolsSnapshot,
  moduleSnapshot,
} from "../../contracts/views/__tests__/fixtures";
import type { DevtoolsSnapshot } from "../../contracts/snapshot.types";
import { messagesForLocale } from "../messages";
import { ModulesTab } from "../tabs/modules";

function setFetch(implementation: typeof fetch) {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(implementation),
  });
}

function answerWith(snapshot: DevtoolsSnapshot) {
  setFetch(async () => new Response(JSON.stringify(snapshot), { status: 200 }));
}

function mount() {
  return render(
    <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
      <ModulesTab />
    </TestIntlProvider>,
  );
}

const cardOf = async (key: string) => {
  const card = (await screen.findByText(key)).closest("li");
  if (card === null) {
    throw new Error("no card");
  }
  return within(card);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ModulesTab edges", () => {
  it("joins the default roles of a permission with a comma and a space", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            permissions: [
              {
                key: "uploads.manage",
                defaultRoles: ["owner", "admin"],
                grantedBy: [],
              },
            ],
          }),
        ],
      }),
    );

    mount();

    expect(
      (await cardOf("uploads")).getByText("uploads.manage · owner, admin"),
    ).toBeInTheDocument();
  });

  it("omits every section whose list is empty", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            commands: [],
            events: [],
            slots: [],
            permissions: [],
            env: [],
          }),
        ],
      }),
    );

    mount();

    const card = await cardOf("uploads");
    for (const title of [
      "Commands",
      "Events",
      "Slots",
      "Permissions",
      "Environment",
    ]) {
      expect(card.queryByText(title)).not.toBeInTheDocument();
    }
    expect(card.getByText("Access: roles")).toBeInTheDocument();
  });

  it("shows each section exactly when its list has items", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [
          moduleSnapshot({
            commands: ["uploads.delete"],
            events: [],
            slots: [],
            permissions: [],
            env: [{ name: "API_KEY_PEPPER", present: true }],
          }),
        ],
      }),
    );

    mount();

    const card = await cardOf("uploads");
    expect(card.getByText("Commands")).toBeInTheDocument();
    expect(card.getByText("Environment")).toBeInTheDocument();
    expect(card.queryByText("Events")).not.toBeInTheDocument();
    expect(card.queryByText("Slots")).not.toBeInTheDocument();
    expect(card.queryByText("Permissions")).not.toBeInTheDocument();
  });

  it("aborts the snapshot request when it unmounts", () => {
    let signal: AbortSignal | null | undefined;
    setFetch(async (_input, init) => {
      signal = init?.signal;
      return new Promise<Response>(() => undefined);
    });

    const { unmount } = mount();
    expect(signal?.aborted).toBe(false);
    unmount();

    expect(signal?.aborted).toBe(true);
  });

  it("stays silent when the request fails after unmount", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail: (reason: Error) => void = () => undefined;
    setFetch(
      () =>
        new Promise<Response>((_resolve, reject) => {
          fail = reject;
        }),
    );

    const { unmount, container } = mount();
    unmount();
    fail(new TypeError("aborted"));
    await Promise.resolve();

    expect(errors).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });

  it("goes from loading to the loaded content", async () => {
    let release: (response: Response) => void = () => undefined;
    setFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );

    mount();

    expect(screen.getByText("Loading the snapshot…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    release(new Response(JSON.stringify(devtoolsSnapshot()), { status: 200 }));
    expect(await screen.findByText("uploads")).toBeInTheDocument();
    expect(screen.queryByText("Loading the snapshot…")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("goes from loading to the error alert for a non-ok answer", async () => {
    setFetch(async () => new Response("{}", { status: 503 }));

    mount();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Could not load the snapshot",
      ),
    );
    expect(screen.queryByText("Loading the snapshot…")).not.toBeInTheDocument();
  });

  it("renders the module content after a successful fetch", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [moduleSnapshot({ key: "invoices", version: "2.0.0" })],
      }),
    );

    mount();

    expect(await screen.findByText("invoices")).toBeInTheDocument();
    expect(screen.getByText("v2.0.0 · enabled")).toBeInTheDocument();
    expect(screen.queryByText("Loading the snapshot…")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows loading again after a failure and a remount", async () => {
    setFetch(async () => new Response("{}", { status: 500 }));
    const first = mount();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    first.unmount();

    let release: (response: Response) => void = () => undefined;
    setFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    mount();

    expect(screen.getByText("Loading the snapshot…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    release(new Response(JSON.stringify(devtoolsSnapshot()), { status: 200 }));
    expect(await screen.findByText("uploads")).toBeInTheDocument();
    expect(screen.queryByText("Loading the snapshot…")).not.toBeInTheDocument();
  });

  it("shows the loading text before the fetch resolves", () => {
    setFetch(() => new Promise<Response>(() => undefined));

    mount();

    expect(screen.getByText("Loading the snapshot…")).toBeInTheDocument();
    expect(screen.queryByText("uploads")).not.toBeInTheDocument();
  });
});
