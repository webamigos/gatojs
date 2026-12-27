import { beforeEach, describe, expect, it, vi } from "vitest";
import { logRow } from "../../../../contracts/views/logs";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { LogsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const STACK = [
  "TypeError: boom",
  "    at rename (src/crm.ts:10:5)",
  "    at POST (src/route.ts:3:1)",
].join("\n");

const failure = (attributes: Record<string, unknown>) =>
  entry(1, "log", { level: "error", message: "failed", attributes });

describe("the stack of a logged error", () => {
  beforeEach(resetStore);

  it("has real line breaks", () => {
    const text = logRow(
      failure({ "error.type": "TypeError", "error.stacktrace": STACK }),
    ).attributesText;

    expect(text).toContain(STACK);
    expect(text).not.toContain("\\n");
    expect(text).toContain("error.type");
  });

  it("is shown in lines", () => {
    seed(failure({ "error.stacktrace": STACK }));

    const { container } = renderTab(<LogsTab />);

    const block = [
      ...container.querySelectorAll<HTMLElement>(".whitespace-pre-wrap"),
    ].find((element) => element.textContent?.includes(STACK));
    expect(block).toBeTruthy();
  });

  it("still hides a secret attribute next to it", () => {
    const text = logRow(
      failure({ password: "hunter2", "error.stacktrace": STACK }),
    ).attributesText;

    expect(text).toContain("[REDACTED]");
    expect(text).not.toContain("hunter2");
  });
});

describe("a text with a backslash and an n", () => {
  it("is not broken into lines", () => {
    const text = logRow(failure({ path: "C:\\new" })).attributesText;

    expect(text).not.toContain("\n");
    expect(text).toContain("new");
  });
});
