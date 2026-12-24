import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { twoFactorPageHref } from "../two-factor-url";

const ORIGIN = "https://app.example";

function nextValues(href: string): string[] {
  return new URL(href, ORIGIN).searchParams.getAll("next");
}

describe("twoFactorPageHref", () => {
  it.each([
    ["/en/sign-in", "?next=/invoices", "/en/two-factor?next=%2Finvoices"],
    ["/sign-in", "", "/two-factor"],
    ["/en/sign-in", "", "/en/two-factor"],
    ["/sign-in", "?next=/invoices", "/two-factor?next=%2Finvoices"],
    [
      "/sign-in",
      "?next=%2Finvoices%3Fpage%3D2%26q%3Da",
      "/two-factor?next=%2Finvoices%3Fpage%3D2%26q%3Da",
    ],
    ["/en/accept-invitation/abc", "", "/en/two-factor"],
    ["/en", "", "/en/two-factor"],
    ["/", "", "/two-factor"],
    ["/english/sign-in", "", "/two-factor"],
    ["/sign-in/en", "", "/two-factor"],
  ])("%s with %j leads to %s", (pathname, search, expected) => {
    expect(twoFactorPageHref({ pathname, search })).toBe(expected);
  });

  it.each([
    ["another host", "?next=//evil.example"],
    ["another host, encoded", "?next=%2F%2Fevil.example"],
    ["an absolute URL", "?next=https://evil.example/x"],
    ["a script URL", "?next=javascript:alert(1)"],
    ["a backslash", "?next=/%5Cevil.example"],
    ["another host after a locale", "?next=/en//evil.example"],
    ["another host after the default locale", "?next=/pl%2F%2Fevil.example"],
    ["a control character", "?next=/%0Aevil"],
    ["a relative path", "?next=invoices"],
    ["an empty value", "?next="],
    ["a path of 513 characters", `?next=/${"a".repeat(512)}`],
  ])("drops a next with %s", (_case, search) => {
    expect(twoFactorPageHref({ pathname: "/sign-in", search })).toBe(
      "/two-factor",
    );
  });

  it("keeps a next of 512 characters", () => {
    const next = `/${"a".repeat(511)}`;

    expect(
      nextValues(
        twoFactorPageHref({ pathname: "/sign-in", search: `?next=${next}` }),
      ),
    ).toEqual([next]);
  });

  it("lets no second next through", () => {
    expect(
      nextValues(
        twoFactorPageHref({
          pathname: "/sign-in",
          search: "?next=/invoices&next=//evil.example",
        }),
      ),
    ).toEqual(["/invoices"]);
  });

  it.each([
    [
      "a safe one after a safe one",
      "?next=/invoices&next=/orders",
      "/two-factor?next=%2Finvoices",
    ],
    [
      "a safe one after an unsafe one",
      "?next=//evil.example&next=/orders",
      "/two-factor",
    ],
    [
      "a safe one after another parameter and a safe one",
      "?client_id=c-1&next=/invoices&next=/orders",
      "/two-factor?client_id=c-1&next=%2Finvoices",
    ],
  ])("drops every next but the first: %s", (_case, search, expected) => {
    expect(twoFactorPageHref({ pathname: "/sign-in", search })).toBe(expected);
  });

  it("keeps a next that follows other parameters", () => {
    expect(
      twoFactorPageHref({
        pathname: "/sign-in",
        search: "?client_id=c-1&next=/invoices&sig=s-1",
      }),
    ).toBe("/two-factor?client_id=c-1&next=%2Finvoices&sig=s-1");
  });

  it.each([
    ["with", "?state=a?b&sig=s?1", "/two-factor?state=a?b&sig=s?1"],
    ["without", "state=a?b&sig=s?1", "/two-factor?state=a?b&sig=s?1"],
  ])(
    "keeps a question mark inside a query %s a leading one",
    (_case, search, expected) => {
      expect(twoFactorPageHref({ pathname: "/sign-in", search })).toBe(
        expected,
      );
    },
  );

  it("keeps a signed query string unchanged and in order", () => {
    expect(
      twoFactorPageHref({
        pathname: "/sign-in",
        search:
          "?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1",
      }),
    ).toBe(
      "/two-factor?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1",
    );
  });

  it.each([
    "password",
    "currentPassword",
    "newPassword",
    "confirmPassword",
    "code",
    "backupCode",
    "email",
  ])("drops %s and keeps everything around it", (name) => {
    expect(
      twoFactorPageHref({
        pathname: "/sign-in",
        search: `?client_id=c-1&${name}=typed-value&next=/invoices&scope=files%3Aread&sig=s-1`,
      }),
    ).toBe(
      "/two-factor?client_id=c-1&next=%2Finvoices&scope=files%3Aread&sig=s-1",
    );
  });

  it.each([
    ["the only parameters", "?email=a%40b.example&password=x", "/two-factor"],
    ["without a leading ?", "password=x&sig=s-1", "/two-factor?sig=s-1"],
    ["sent twice", "?password=x&sig=s-1&password=y", "/two-factor?sig=s-1"],
    ["with an encoded name", "?p%61ssword=x&sig=s-1", "/two-factor?sig=s-1"],
    ["without a value", "?password&sig=s-1", "/two-factor?sig=s-1"],
    [
      "next to an unsafe next",
      "?password=x&next=//evil.example&sig=s-1",
      "/two-factor?sig=s-1",
    ],
  ])("drops typed values %s", (_case, search, expected) => {
    expect(twoFactorPageHref({ pathname: "/sign-in", search })).toBe(expected);
  });

  it("keeps parameters whose names only resemble a typed value", () => {
    expect(
      twoFactorPageHref({
        pathname: "/sign-in",
        search:
          "?response_type=code&code_challenge=c-2&code_challenge_method=S256&email_hint=1",
      }),
    ).toBe(
      "/two-factor?response_type=code&code_challenge=c-2&code_challenge_method=S256&email_hint=1",
    );
  });

  const otherParameters = fc.array(
    fc.stringMatching(/^x_[a-z]{1,8}=([A-Za-z0-9?*.-]|%3A|%20){0,8}$/),
    { minLength: 1, maxLength: 4 },
  );

  test.prop([otherParameters, otherParameters])(
    "a password is cut out and the rest stays as it was written",
    (before, after) => {
      expect(
        twoFactorPageHref({
          pathname: "/sign-in",
          search: `?${before.join("&")}&password=x&${after.join("&")}`,
        }),
      ).toBe(`/two-factor?${before.join("&")}&${after.join("&")}`);
    },
  );

  test.prop([
    fc.stringMatching(
      /^\/[a-z0-9-]{1,20}(\/[a-z0-9-]{1,10}){0,2}(\?q=[a-ząłé &#=+%]{0,10})?$/,
    ),
  ])("a safe next survives unchanged", (next) => {
    expect(
      nextValues(
        twoFactorPageHref({
          pathname: "/en/sign-in",
          search: `?next=${encodeURIComponent(next)}`,
        }),
      ),
    ).toEqual([next]);
  });

  test.prop([
    fc.oneof(
      fc.string(),
      fc.string().map((rest) => `//${rest}`),
      fc.string().map((rest) => `/\\${rest}`),
      fc.webUrl(),
    ),
  ])("a next never points outside the app", (next) => {
    const href = twoFactorPageHref({
      pathname: "/sign-in",
      search: `?${new URLSearchParams({ next }).toString()}`,
    });

    expect(
      nextValues(href).filter((value) => !/^\/(?!\/)[^\\]*$/.test(value)),
    ).toEqual([]);
  });

  test.prop([
    fc.oneof(
      fc.webPath(),
      fc.webPath().map((path) => `//evil.example${path}`),
      fc.webPath().map((path) => `/en${path}`),
    ),
  ])("every page leads to the code page of this app", (pathname) => {
    const url = new URL(twoFactorPageHref({ pathname, search: "" }), ORIGIN);

    expect(url.origin).toBe("https://app.example");
    expect(["/two-factor", "/en/two-factor", "/pl/two-factor"]).toContain(
      url.pathname,
    );
  });
});
