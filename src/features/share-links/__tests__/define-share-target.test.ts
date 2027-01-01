import { describe, expect, it } from "vitest";
import {
  defineShareTarget,
  ShareLinkError,
  type ShareTarget,
} from "../define-share-target";

function target(overrides: Partial<ShareTarget> = {}): ShareTarget {
  return {
    key: "quotes.version",
    label: { en: "Quote", pl: "Oferta" },
    permission: "quotes.send",
    path: (token) => `/shared/quotes/${token}`,
    ...overrides,
  };
}

describe("a target of share links", () => {
  it("keeps what the feature declared", () => {
    const defined = defineShareTarget(target());

    expect(defined).toMatchObject({
      key: "quotes.version",
      label: { en: "Quote", pl: "Oferta" },
      permission: "quotes.send",
    });
    expect(defined.path("abc")).toBe("/shared/quotes/abc");
  });

  it("does not change after it was defined", () => {
    const source = { ...target() };
    const defined = defineShareTarget(source);
    source.permission = "quotes.anybody";

    expect(Object.isFrozen(defined)).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
    expect(defined.permission).toBe("quotes.send");
  });

  it.each(["quotes.version", "sales-orders.order-page", "q.v", "crm2.form-3"])(
    "may have the key %s",
    (key) => {
      expect(defineShareTarget(target({ key })).key).toBe(key);
    },
  );

  it.each([
    "",
    "quotes",
    ".version",
    "quotes.",
    "quotes.version.pdf",
    "quotes..version",
    "Quotes.version",
    "quotes.orderPage",
    "quotes.order_page",
    "quotes version",
    "quotes.-version",
    "quotes.version-",
    "-quotes.version",
    " quotes.version",
    "quotes.version\n",
    "quotes/version",
  ])("is refused with the key %j", (key) => {
    expect(() => defineShareTarget(target({ key }))).toThrow(ShareLinkError);
  });

  it.each(["", " ", "\t\n"])(
    "is refused with the blank permission %j",
    (permission) => {
      expect(() => defineShareTarget(target({ permission }))).toThrow(
        ShareLinkError,
      );
    },
  );

  it.each<[string, ShareTarget["path"]]>([
    ["outside of /shared/", (token) => `/quotes/${token}`],
    ["next to /shared/", (token) => `/shared-quotes/${token}`],
    ["without the first slash", (token) => `shared/quotes/${token}`],
    ["on another site", (token) => `https://evil.example/shared/${token}`],
    ["under another page", (token) => `/app/shared/quotes/${token}`],
    ["with the token in the query", (token) => `/shared/quotes?token=${token}`],
    ["with the token after a hash", (token) => `/shared/quotes#${token}`],
    ["with text after the token", (token) => `/shared/quotes/${token}/pdf`],
    ["with a slash after the token", (token) => `/shared/quotes/${token}/`],
    ["with text before the token", (token) => `/shared/quotes/q-${token}`],
    ["without the token", () => "/shared/quotes/"],
  ])("is refused with a path %s", (_label, path) => {
    expect(() => defineShareTarget(target({ path }))).toThrow(ShareLinkError);
  });

  it("names the key in a refusal", () => {
    expect(() =>
      defineShareTarget(target({ path: (token) => `/quotes/${token}` })),
    ).toThrow("quotes.version");
  });
});
