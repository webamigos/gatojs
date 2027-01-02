import { StrictMode } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { server } = vi.hoisted(() => ({
  server: { received: [] as unknown[][], isLost: false },
}));

// WHY: vi.fn() handles the rejection of each promise it returns, so it would hide one that the
// component does not handle.
vi.mock("../../services/commands/record-opening", () => ({
  recordOpening: async (...input: unknown[]) => {
    server.received.push(input);
    if (server.isLost) {
      throw new Error("connection lost");
    }
  },
}));

import { TOKEN, WRONG_TOKEN } from "../../__tests__/share-links-fixture";
import { OpeningBeacon } from "../opening-beacon";

const beacon = <OpeningBeacon token={TOKEN} target="quotes.version" />;
const SENT_ONCE = [[{ token: TOKEN, target: "quotes.version" }]];

function laterTasks(): Promise<void> {
  return act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
}

beforeEach(() => {
  server.received = [];
  server.isLost = false;
});

describe("the message that a page was shown", () => {
  it("is sent once, with the token and the target, and shows nothing", async () => {
    const { container } = render(beacon);

    await waitFor(() => expect(server.received).toEqual(SENT_ONCE));
    expect(container).toBeEmptyDOMElement();
  });

  it("is sent once in strict mode", async () => {
    render(<StrictMode>{beacon}</StrictMode>);
    await laterTasks();

    expect(server.received).toEqual(SENT_ONCE);
  });

  it("is not sent again when the page renders again", async () => {
    const { rerender } = render(beacon);
    await laterTasks();
    rerender(<OpeningBeacon token={TOKEN} target="quotes.version" />);
    await laterTasks();

    expect(server.received).toEqual(SENT_ONCE);
  });

  it("is not sent again when the page gets another token", async () => {
    const { rerender } = render(beacon);
    await laterTasks();
    rerender(<OpeningBeacon token={WRONG_TOKEN} target="quotes.version" />);
    await laterTasks();

    expect(server.received).toEqual(SENT_ONCE);
  });

  it("is not sent by the server that makes the page", async () => {
    expect(renderToString(beacon)).toBe("");
    await laterTasks();

    expect(server.received).toEqual([]);
  });

  it("changes nothing for the visitor when it cannot be sent", async () => {
    const unhandled: unknown[] = [];
    const remember = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", remember);
    server.isLost = true;

    const { container } = render(
      <div>
        <p>The quote</p>
        {beacon}
      </div>,
    );
    await laterTasks();
    process.off("unhandledRejection", remember);

    expect(server.received).toEqual(SENT_ONCE);
    expect(unhandled).toEqual([]);
    expect(container).toHaveTextContent(/^The quote$/);
  });
});
