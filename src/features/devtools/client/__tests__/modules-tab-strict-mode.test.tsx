import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  devtoolsSnapshot,
  moduleSnapshot,
} from "../../contracts/views/__tests__/fixtures";
import { messagesForLocale } from "../messages";
import { ModulesTab } from "../tabs/modules";

const ERROR_TEXT = "Could not load the snapshot";

function setFetch(implementation: typeof fetch) {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(implementation),
  });
}

function abortableDelayedFetch(snapshotJson: string, resolveAfterMs: number) {
  setFetch(
    (_input, init) =>
      new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(
          () => resolve(new Response(snapshotJson, { status: 200 })),
          resolveAfterMs,
        );
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
  );
}

function mountStrict() {
  return render(
    <StrictMode>
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <ModulesTab />
      </TestIntlProvider>
    </StrictMode>,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("ModulesTab under StrictMode", () => {
  it("never shows the error alert while the aborted first fetch settles", async () => {
    vi.useFakeTimers();
    const alertSeen = vi.fn();
    const observer = new MutationObserver(() => {
      if (screen.queryByRole("alert") !== null) {
        alertSeen();
      }
    });
    abortableDelayedFetch(
      JSON.stringify(
        devtoolsSnapshot({
          modules: [moduleSnapshot({ key: "invoices", version: "2.0.0" })],
        }),
      ),
      50,
    );

    mountStrict();
    observer.observe(document.body, { childList: true, subtree: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
    expect(screen.getByText("Loading the snapshot…")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    observer.disconnect();
    vi.useRealTimers();

    expect(screen.getByText("invoices")).toBeInTheDocument();
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
    expect(alertSeen).not.toHaveBeenCalled();
  });

  it("still shows the alert for a real non-ok answer", async () => {
    setFetch(async () => new Response("{}", { status: 500 }));

    mountStrict();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TEXT),
    );
    expect(screen.queryByText("Loading the snapshot…")).not.toBeInTheDocument();
  });

  it("still shows the alert for a real network failure", async () => {
    setFetch(async () => {
      throw new TypeError("network down");
    });

    mountStrict();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(ERROR_TEXT),
    );
  });
});
