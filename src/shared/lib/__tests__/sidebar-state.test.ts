import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  DEFAULT_SIDEBAR_STATE,
  parseSidebarState,
  sidebarCookie,
} from "../sidebar-state";

describe("DEFAULT_SIDEBAR_STATE", () => {
  it("is a wide sidebar without opened groups", () => {
    expect(DEFAULT_SIDEBAR_STATE).toEqual({ collapsed: false, openGroups: [] });
  });
});

describe("sidebarCookie", () => {
  it("writes a narrow sidebar for a year, for every path", () => {
    expect(sidebarCookie({ collapsed: true, openGroups: [] })).toBe(
      "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });

  it("writes a wide sidebar with its opened groups in their order", () => {
    expect(
      sidebarCookie({ collapsed: false, openGroups: ["settings", "crm"] }),
    ).toBe(
      "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22settings%22%2C%22crm%22%5D%7D; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });

  it("encodes a group id that would add an attribute to the cookie", () => {
    expect(
      sidebarCookie({ collapsed: true, openGroups: ["a; Domain=evil"] }),
    ).toBe(
      "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%22a%3B%20Domain%3Devil%22%5D%7D; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });
});

describe("parseSidebarState", () => {
  it("reads a narrow sidebar with its opened groups", () => {
    expect(
      parseSidebarState('{"collapsed":true,"openGroups":["settings","crm"]}'),
    ).toEqual({ collapsed: true, openGroups: ["settings", "crm"] });
  });

  it("reads a wide sidebar with an opened group", () => {
    expect(
      parseSidebarState('{"collapsed":false,"openGroups":["settings"]}'),
    ).toEqual({ collapsed: false, openGroups: ["settings"] });
  });

  it("keeps the id of a group that may no longer exist", () => {
    expect(
      parseSidebarState('{"collapsed":true,"openGroups":["gone"]}'),
    ).toEqual({ collapsed: true, openGroups: ["gone"] });
  });

  it.each([
    [undefined],
    [""],
    [" "],
    ["{"],
    ["null"],
    ["[]"],
    ["[true,[]]"],
    ["1"],
    ["true"],
    ['"collapsed"'],
    ["undefined"],
    ['{"collapsed":"yes"}'],
    ['{"collapsed":"true","openGroups":[]}'],
    ['{"collapsed":1,"openGroups":["settings"]}'],
    ['{"collapsed":null,"openGroups":["settings"]}'],
    ['{"collapsed":true,"openGroups":"settings"}'],
    ['{"collapsed":true,"openGroups":null}'],
    ['{"collapsed":true,"openGroups":{"0":"settings"}}'],
    ['{"collapsed":true,"openGroups":[1]}'],
    ['{"collapsed":true,"openGroups":[null]}'],
    ['{"collapsed":true,"openGroups":[["settings"]]}'],
    ['{"collapsed":true,"openGroups":["settings",{"id":"crm"}]}'],
    ['{"collapsed":true,"openGroups":["settings"]'],
  ])("reads %j as the default state", (raw) => {
    expect(parseSidebarState(raw)).toEqual({
      collapsed: false,
      openGroups: [],
    });
  });

  it.each([
    ["a long text", "x".repeat(1_000_000)],
    ["very deep lists", "[".repeat(1_000_000)],
    [
      "a long list cut in the middle",
      `{"collapsed":true,"openGroups":["${"x".repeat(1_000_000)}`,
    ],
  ])("reads %s as the default state", (_label, raw) => {
    expect(parseSidebarState(raw)).toEqual({
      collapsed: false,
      openGroups: [],
    });
  });

  test.prop([fc.oneof(fc.string({ unit: "binary" }), fc.json())])(
    "never throws and always gives a boolean and a list of texts",
    (raw) => {
      expect(parseSidebarState(raw)).toEqual({
        collapsed: expect.any(Boolean),
        openGroups: expect.toSatisfy(
          (groups: unknown) =>
            Array.isArray(groups) &&
            groups.every((group) => typeof group === "string"),
        ),
      });
    },
  );
});

describe("a written cookie in the next request", () => {
  test.prop([fc.boolean(), fc.array(fc.string({ unit: "binary" }))])(
    "gives the same state, between other cookies",
    (collapsed, openGroups) => {
      const [pair] = sidebarCookie({ collapsed, openGroups }).split(";");
      const request = new NextRequest("http://localhost/dashboard", {
        headers: { cookie: `NEXT_LOCALE=en; ${pair}; other=1` },
      });

      expect(parseSidebarState(request.cookies.get("sidebar")?.value)).toEqual({
        collapsed,
        openGroups,
      });
    },
  );
});
