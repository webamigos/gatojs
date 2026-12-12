import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { test } from "@fast-check/vitest";
import {
  POPOUT_CHANNEL,
  POPOUT_FEATURES,
  POPOUT_WINDOW_NAME,
  isPopoutPath,
  openPopout,
  parseChannelMessage,
  popoutUrl,
} from "../popout";

const slotEntry = {
  seq: -3,
  at: "2026-12-11T10:00:00.000Z",
  session: null,
  requestId: null,
  page: "/pl/users",
  kind: "slot",
  module: null,
  durationMs: null,
  data: { slot: "dashboard.widgets" },
};

describe("pop-out constants", () => {
  it("names the window, its features and the channel", () => {
    expect(POPOUT_WINDOW_NAME).toBe("gato-devtools");
    expect(POPOUT_FEATURES).toBe("popup,width=1100,height=640");
    expect(POPOUT_CHANNEL).toBe("gato-devtools");
  });
});

describe("openPopout", () => {
  it("opens the url once with the fixed name and features and returns the window", () => {
    const popup = { closed: false } as Window;
    const open = vi.fn(() => popup);

    const result = openPopout({ open }, "/gato-devtools");

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      "/gato-devtools",
      "gato-devtools",
      "popup,width=1100,height=640",
    );
    expect(result).toEqual({ status: "opened", window: popup });
    expect(result.status === "opened" && result.window).toBe(popup);
  });

  it("reports a null window as blocked", () => {
    const open = vi.fn(() => null);

    expect(openPopout({ open }, "/gato-devtools")).toEqual({
      status: "blocked",
    });
  });

  it("reuses the same window name on a second call", () => {
    const popup = { closed: false } as Window;
    const open = vi.fn(
      (_url: string, _name: string, _features: string): Window | null => popup,
    );

    openPopout({ open }, "/en/gato-devtools");
    openPopout({ open }, "/en/gato-devtools");

    expect(open).toHaveBeenCalledTimes(2);
    expect(open.mock.calls[1]).toEqual([
      "/en/gato-devtools",
      "gato-devtools",
      "popup,width=1100,height=640",
    ]);
  });

  it("passes the given url through untouched", () => {
    const open = vi.fn(
      (_url: string, _name: string, _features: string): Window | null => null,
    );

    openPopout({ open }, "/en/gato-devtools?x=1");

    expect(open.mock.calls[0]?.[0]).toBe("/en/gato-devtools?x=1");
  });
});

describe("parseChannelMessage", () => {
  it("returns the entry of a v1 message with the expected epoch", () => {
    expect(
      parseChannelMessage({ v: 1, epoch: "e1", entry: slotEntry }, "e1"),
    ).toEqual(slotEntry);
  });

  it("rejects a message of another epoch", () => {
    expect(
      parseChannelMessage({ v: 1, epoch: "e2", entry: slotEntry }, "e1"),
    ).toBeNull();
  });

  it("rejects another protocol version", () => {
    expect(
      parseChannelMessage({ v: 2, epoch: "e1", entry: slotEntry }, "e1"),
    ).toBeNull();
    expect(
      parseChannelMessage({ v: "1", epoch: "e1", entry: slotEntry }, "e1"),
    ).toBeNull();
    expect(
      parseChannelMessage({ epoch: "e1", entry: slotEntry }, "e1"),
    ).toBeNull();
  });

  it("rejects null, primitives and arrays", () => {
    for (const raw of [null, undefined, "x", 1, true, [], [slotEntry]]) {
      expect(parseChannelMessage(raw, "e1")).toBeNull();
    }
  });

  it("rejects a message without an entry or with a malformed one", () => {
    expect(parseChannelMessage({ v: 1, epoch: "e1" }, "e1")).toBeNull();
    expect(
      parseChannelMessage({ v: 1, epoch: "e1", entry: null }, "e1"),
    ).toBeNull();
    expect(
      parseChannelMessage({ v: 1, epoch: "e1", entry: "x" }, "e1"),
    ).toBeNull();
    expect(
      parseChannelMessage(
        { v: 1, epoch: "e1", entry: { ...slotEntry, seq: "1" } },
        "e1",
      ),
    ).toBeNull();
    expect(
      parseChannelMessage(
        { v: 1, epoch: "e1", entry: { ...slotEntry, kind: 5 } },
        "e1",
      ),
    ).toBeNull();
    expect(
      parseChannelMessage(
        { v: 1, epoch: "e1", entry: { ...slotEntry, at: undefined } },
        "e1",
      ),
    ).toBeNull();
  });

  it("rejects a non-string epoch even when it equals the expected one loosely", () => {
    expect(
      parseChannelMessage({ v: 1, epoch: 1, entry: slotEntry }, "1"),
    ).toBeNull();
    expect(
      parseChannelMessage({ v: 1, epoch: undefined, entry: slotEntry }, ""),
    ).toBeNull();
  });

  test.prop([fc.string(), fc.string()])(
    "accepts exactly the matching epoch",
    (sent, expected) => {
      const parsed = parseChannelMessage(
        { v: 1, epoch: sent, entry: slotEntry },
        expected,
      );

      expect(parsed).toEqual(sent === expected ? slotEntry : null);
    },
  );

  test.prop([fc.anything()])("never throws on arbitrary input", (raw) => {
    expect(() => parseChannelMessage(raw, "e1")).not.toThrow();
  });
});

describe("isPopoutPath", () => {
  it("accepts the unprefixed and the locale-prefixed pop-out path", () => {
    expect(isPopoutPath("/gato-devtools")).toBe(true);
    expect(isPopoutPath("/en/gato-devtools")).toBe(true);
    expect(isPopoutPath("/pl/gato-devtools")).toBe(true);
  });

  it("rejects paths that merely contain or start like it", () => {
    expect(isPopoutPath("/x/gato-devtools")).toBe(false);
    expect(isPopoutPath("/gato-devtools-x")).toBe(false);
    expect(isPopoutPath("/gato-devtools/")).toBe(false);
    expect(isPopoutPath("/en/gato-devtools/more")).toBe(false);
    expect(isPopoutPath("/a/b/gato-devtools")).toBe(false);
    expect(isPopoutPath("/EN/gato-devtools")).toBe(false);
    expect(isPopoutPath("/eng/gato-devtools")).toBe(false);
    expect(isPopoutPath("/12/gato-devtools")).toBe(false);
    expect(isPopoutPath("gato-devtools")).toBe(false);
    expect(isPopoutPath("/")).toBe(false);
    expect(isPopoutPath("")).toBe(false);
  });

  it("rejects a missing pathname", () => {
    expect(isPopoutPath(null)).toBe(false);
  });

  test.prop([fc.string().filter((s) => !s.endsWith("gato-devtools"))])(
    "rejects any path not ending in gato-devtools",
    (path) => {
      expect(isPopoutPath(path)).toBe(false);
    },
  );
});

describe("popoutUrl", () => {
  it("omits the prefix for the default locale and adds it otherwise", () => {
    expect(popoutUrl("pl")).toBe("/gato-devtools");
    expect(popoutUrl("en")).toBe("/en/gato-devtools");
  });
});

describe("parseChannelMessage entry fields", () => {
  const message = (entry: unknown) => ({ v: 1, epoch: "e1", entry });

  it("accepts a numeric durationMs and a null one", () => {
    expect(
      parseChannelMessage(message({ ...slotEntry, durationMs: 12 }), "e1"),
    ).toEqual({ ...slotEntry, durationMs: 12 });
    expect(
      parseChannelMessage(message({ ...slotEntry, durationMs: null }), "e1"),
    ).toEqual(slotEntry);
  });

  it("rejects a non-numeric or missing durationMs", () => {
    expect(
      parseChannelMessage(message({ ...slotEntry, durationMs: "5" }), "e1"),
    ).toBeNull();
    expect(
      parseChannelMessage(
        message({ ...slotEntry, durationMs: undefined }),
        "e1",
      ),
    ).toBeNull();
  });

  it("accepts string values for the nullable fields", () => {
    const filled = {
      ...slotEntry,
      session: "s1",
      requestId: "r1",
      module: "billing",
    };

    expect(parseChannelMessage(message(filled), "e1")).toEqual(filled);
  });

  it("rejects a non-string, non-null value in each nullable field", () => {
    for (const field of ["session", "requestId", "page", "module"]) {
      expect(
        parseChannelMessage(message({ ...slotEntry, [field]: 5 }), "e1"),
      ).toBeNull();
      expect(
        parseChannelMessage(
          message({ ...slotEntry, [field]: undefined }),
          "e1",
        ),
      ).toBeNull();
    }
  });

  it("rejects a numeric seq given as NaN-free string and a non-string at", () => {
    expect(
      parseChannelMessage(message({ ...slotEntry, at: 5 }), "e1"),
    ).toBeNull();
  });
});

describe("parseChannelMessage kind and data", () => {
  const message = (overrides: Record<string, unknown>) => ({
    v: 1,
    epoch: "e1",
    entry: { ...slotEntry, ...overrides },
  });

  it("rejects an unknown kind", () => {
    expect(parseChannelMessage(message({ kind: "bogus" }), "e1")).toBeNull();
  });

  it("rejects data that is not a plain object", () => {
    expect(parseChannelMessage(message({ data: null }), "e1")).toBeNull();
    expect(parseChannelMessage(message({ data: [] }), "e1")).toBeNull();
    expect(parseChannelMessage(message({ data: "x" }), "e1")).toBeNull();
    expect(parseChannelMessage(message({ data: undefined }), "e1")).toBeNull();
  });

  it("accepts every known kind with an object data", () => {
    for (const kind of ["command", "event", "tenant-scope", "override"]) {
      expect(parseChannelMessage(message({ kind }), "e1")?.kind).toBe(kind);
    }
  });
});
