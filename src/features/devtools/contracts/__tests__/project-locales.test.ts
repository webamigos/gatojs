import { describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

vi.mock("@/i18n/locales.generated", () => ({
  locales: ["en", "pt-BR", "es-419"],
  defaultLocale: "en",
}));

import { filterEntries } from "../entry-store";
import { isPopoutPath, popoutUrl } from "../popout";

const entryOn = (page: string): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-27T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page,
  kind: "query",
  module: null,
  durationMs: null,
  data: {},
});

const isSamePage = (recorded: string, open: string) =>
  filterEntries([entryOn(recorded)], { text: "", page: open }).length === 1;

describe("the path of the pop-out", () => {
  it.each(["/gato-devtools", "/pt-BR/gato-devtools", "/es-419/gato-devtools"])(
    "is %s",
    (path) => {
      expect(isPopoutPath(path)).toBe(true);
    },
  );

  it.each([
    "/abcd/gato-devtools",
    "/de/gato-devtools",
    "/pt/gato-devtools",
    "/fr-CA/gato-devtools",
    "/pt-BR/x/gato-devtools",
    "/pt-BR/gato-devtools/x",
  ])("is not %s, which has no locale of the project", (path) => {
    expect(isPopoutPath(path)).toBe(false);
  });

  it("is recognised as the console itself writes it", () => {
    expect(popoutUrl("pt-BR")).toBe("/pt-BR/gato-devtools");
    expect(isPopoutPath(popoutUrl("pt-BR"))).toBe(true);
  });
});

describe("the page filter", () => {
  it.each([
    ["/pt-BR/users", "/users"],
    ["/users", "/pt-BR/users"],
    ["/es-419/users", "/pt-BR/users"],
    ["/en/users", "/users"],
    ["/pt-BR", "/"],
  ])("takes %s and %s as one page", (recorded, open) => {
    expect(isSamePage(recorded, open)).toBe(true);
  });

  it.each([
    ["/api/users", "/users"],
    ["/hr/users", "/users"],
    ["/fr-CA/users", "/users"],
    ["/pt-BRX/users", "/users"],
    ["/pt-BR/en/users", "/users"],
  ])("keeps %s apart from %s", (recorded, open) => {
    expect(isSamePage(recorded, open)).toBe(false);
  });
});
