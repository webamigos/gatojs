import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import type { GatoConfig } from "../gato-config";
import {
  appProblems,
  DEFAULT_HOME_PATH,
  type GatoApp,
} from "../gato-config-app";

function dashboardModule(): ModuleDef {
  return {
    key: "dashboard",
    nav: [
      {
        id: "dashboard.home",
        href: "/dashboard",
        labelKey: "nav",
        icon: "layout-dashboard",
        order: 10,
      },
    ],
    routePrefixes: ["/dashboard"],
  };
}

function accountModule(): ModuleDef {
  return {
    key: "account",
    nav: [
      {
        id: "account.home",
        href: "/account",
        labelKey: "nav",
        icon: "user-cog",
        order: 90,
      },
    ],
    routePrefixes: ["/account"],
  };
}

function usersModule(): ModuleDef {
  return {
    key: "users",
    nav: [
      {
        id: "users.list",
        href: "/users",
        labelKey: "nav",
        multiOrgLabelKey: "nav-members",
        icon: "users",
        order: 80,
      },
    ],
    routePrefixes: ["/users"],
    adminOnly: true,
    multiOrgRoles: ["owner", "admin"],
  };
}

function authModule(): ModuleDef {
  return { key: "auth", nav: [], routePrefixes: ["/sign-in"], public: true };
}

function coreModules(): ModuleDef[] {
  return [authModule(), dashboardModule(), accountModule(), usersModule()];
}

function reportsModule(access: Partial<ModuleDef> = {}): ModuleDef {
  return {
    key: "reports",
    nav: [
      {
        id: "reports.list",
        href: "/reports",
        labelKey: "nav",
        icon: "chart",
        order: 30,
      },
    ],
    routePrefixes: ["/reports"],
    ...access,
  };
}

function oddHrefModule(href: string): ModuleDef {
  return {
    key: "odd",
    nav: [{ id: "odd.page", href, labelKey: "nav", icon: "x", order: 1 }],
    routePrefixes: ["/odd"],
  };
}

function withApp(app: GatoApp, rest: GatoConfig = {}): GatoConfig {
  return { ...rest, app };
}

function problemsOf(app: GatoApp, rest: GatoConfig = {}): string[] {
  return appProblems(coreModules(), withApp(app, rest));
}

describe("DEFAULT_HOME_PATH", () => {
  it("is /dashboard", () => {
    expect(DEFAULT_HOME_PATH).toBe("/dashboard");
  });
});

describe("appProblems: empty config", () => {
  it("a config without app has no problems", () => {
    expect(appProblems(coreModules(), {})).toEqual([]);
  });

  it("an empty app block has no problems", () => {
    expect(problemsOf({})).toEqual([]);
  });

  it("a module list without dashboard and a config without homePath has no problems", () => {
    expect(appProblems([authModule(), accountModule()], {})).toEqual([]);
  });

  it("the full valid example has no problems", () => {
    expect(
      problemsOf({
        name: "Acme",
        description: { pl: "Aplikacja Acme", en: "The Acme app" },
        titleTemplate: "%s · Acme",
        icons: {
          icon: { src: "/icon.png", width: 32, height: 32 },
          apple: {
            src: "https://cdn.example.com/apple.png",
            width: 180,
            height: 180,
            alt: "Acme",
          },
        },
        openGraph: {
          image: {
            src: "/og.png",
            width: 1200,
            height: 630,
            alt: "Acme",
          },
        },
        homePath: "/dashboard",
      }),
    ).toEqual([]);
  });
});

describe("appProblems: name", () => {
  it("a blank name is rejected", () => {
    expect(problemsOf({ name: "" })).toEqual(["app.name: must not be blank"]);
  });

  it("a whitespace-only name is rejected as blank", () => {
    expect(problemsOf({ name: "   " })).toEqual([
      "app.name: must not be blank",
    ]);
  });

  it("a 61-character name is rejected", () => {
    expect(problemsOf({ name: "a".repeat(61) })).toEqual([
      "app.name: must be at most 60 characters",
    ]);
  });

  it("a 60-character name is accepted", () => {
    expect(problemsOf({ name: "a".repeat(60) })).toEqual([]);
  });
});

describe("appProblems: titleTemplate", () => {
  it("a template without %s is rejected", () => {
    expect(problemsOf({ titleTemplate: "Acme" })).toEqual([
      'app.titleTemplate: must contain "%s" exactly once',
    ]);
  });

  it("a template with %s twice is rejected", () => {
    expect(problemsOf({ titleTemplate: "%s | %s" })).toEqual([
      'app.titleTemplate: must contain "%s" exactly once',
    ]);
  });

  it("a template with %s once is accepted", () => {
    expect(problemsOf({ titleTemplate: "%s | Acme" })).toEqual([]);
  });
});

describe("appProblems: description", () => {
  it("an unknown locale key is rejected", () => {
    expect(
      problemsOf({
        description: { "not-a-locale": "x" } as GatoApp["description"],
      }),
    ).toEqual(["app.description.not-a-locale: unknown locale: not-a-locale"]);
  });

  it("a 301-character text for a locale is rejected", () => {
    expect(problemsOf({ description: { en: "d".repeat(301) } })).toEqual([
      "app.description.en: must be at most 300 characters",
    ]);
  });

  it("a 300-character text for a locale is accepted", () => {
    expect(
      problemsOf({ description: { pl: "d".repeat(300), en: "x" } }),
    ).toEqual([]);
  });

  it("a 301-character string is rejected", () => {
    expect(problemsOf({ description: "d".repeat(301) })).toEqual([
      "app.description: must be at most 300 characters",
    ]);
  });

  it("a 300-character string is accepted", () => {
    expect(problemsOf({ description: "d".repeat(300) })).toEqual([]);
  });
});

describe("appProblems: icons and Open Graph image", () => {
  it("a relative icon src is rejected", () => {
    expect(
      problemsOf({
        icons: { icon: { src: "icon.png", width: 32, height: 32 } },
      }),
    ).toEqual([
      'app.icons.icon.src: must be an https:// URL or start with a single "/": icon.png',
    ]);
  });

  it("an http icon src is rejected", () => {
    expect(
      problemsOf({
        icons: {
          icon: { src: "http://cdn.x/icon.png", width: 32, height: 32 },
        },
      }),
    ).toEqual([
      'app.icons.icon.src: must be an https:// URL or start with a single "/": http://cdn.x/icon.png',
    ]);
  });

  it("a zero icon width is rejected", () => {
    expect(
      problemsOf({
        icons: { icon: { src: "/icon.png", width: 0, height: 32 } },
      }),
    ).toEqual(["app.icons.icon.width: must be a positive integer: 0"]);
  });

  it("a fractional apple icon height is rejected", () => {
    expect(
      problemsOf({
        icons: { apple: { src: "/apple.png", width: 180, height: 1.5 } },
      }),
    ).toEqual(["app.icons.apple.height: must be a positive integer: 1.5"]);
  });

  it("a protocol-relative Open Graph image src is rejected", () => {
    expect(
      problemsOf({
        openGraph: {
          image: { src: "//cdn.x/og.png", width: 1200, height: 630 },
        },
      }),
    ).toEqual([
      'app.openGraph.image.src: must be an https:// URL or start with a single "/": //cdn.x/og.png',
    ]);
  });

  it("an https Open Graph image src is accepted", () => {
    expect(
      problemsOf({
        openGraph: {
          image: { src: "https://cdn.x/og.png", width: 1200, height: 630 },
        },
      }),
    ).toEqual([]);
  });
});

describe("appProblems: homePath syntax", () => {
  it("a path without a leading slash is rejected", () => {
    expect(problemsOf({ homePath: "dashboard" })).toEqual([
      'app.homePath: must start with a single "/": dashboard',
    ]);
  });

  it("a protocol-relative path is rejected", () => {
    expect(problemsOf({ homePath: "//evil.com" })).toEqual([
      'app.homePath: must start with a single "/": //evil.com',
    ]);
  });

  it("a path with a query is rejected", () => {
    expect(problemsOf({ homePath: "/a?b=1" })).toEqual([
      'app.homePath: must be a path without "?", "#", "\\" or control characters: /a?b=1',
    ]);
  });

  it("a path with a fragment is rejected", () => {
    expect(problemsOf({ homePath: "/a#b" })).toEqual([
      'app.homePath: must be a path without "?", "#", "\\" or control characters: /a#b',
    ]);
  });

  it("a path with a backslash is rejected", () => {
    expect(problemsOf({ homePath: "/a\\b" })).toEqual([
      'app.homePath: must be a path without "?", "#", "\\" or control characters: /a\\b',
    ]);
  });

  it("a path with a control character is rejected", () => {
    expect(problemsOf({ homePath: "/a\tb" })).toEqual([
      'app.homePath: must be a path without "?", "#", "\\" or control characters: /a\tb',
    ]);
  });

  it("a path that starts with the en locale segment is rejected", () => {
    expect(problemsOf({ homePath: "/en/projects" })).toEqual([
      "app.homePath: must not start with a locale segment: /en/projects",
    ]);
  });

  it("a path that is only the pl locale segment is rejected", () => {
    expect(problemsOf({ homePath: "/pl" })).toEqual([
      "app.homePath: must not start with a locale segment: /pl",
    ]);
  });

  it("a locale segment is rejected even when a module declares that href", () => {
    expect(
      appProblems([...coreModules(), oddHrefModule("/en/odd")], {
        app: { homePath: "/en/odd" },
      }),
    ).toEqual(["app.homePath: must not start with a locale segment: /en/odd"]);
  });

  it("a first segment that only starts with a locale name is not a locale segment", () => {
    expect(problemsOf({ homePath: "/english" })).toEqual([
      "app.homePath: no enabled module has a page at /english",
    ]);
  });
});

describe("appProblems: homePath dot segments and percent-encoding", () => {
  it.each(["/odd/..", "/odd/.", "/./odd", "/../odd"])(
    "%s is rejected even when a module declares it as a nav href",
    (homePath) => {
      const problems = appProblems(
        [...coreModules(), oddHrefModule(homePath)],
        {
          app: { homePath },
        },
      );

      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^app\.homePath: /);
      expect(problems[0]).toContain(homePath);
    },
  );

  it.each(["/odd%20page", "/odd/%2e%2e", "/odd/.%2e"])(
    "%s is rejected even when a module declares it as a nav href",
    (homePath) => {
      const problems = appProblems(
        [...coreModules(), oddHrefModule(homePath)],
        {
          app: { homePath },
        },
      );

      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^app\.homePath: /);
      expect(problems[0]).toContain(homePath);
    },
  );

  it("a segment that only contains dots among other characters is accepted", () => {
    expect(
      appProblems([...coreModules(), oddHrefModule("/odd/v1.2")], {
        app: { homePath: "/odd/v1.2" },
      }),
    ).toEqual([]);
  });
});

describe("appProblems: homePath must be a page of an enabled module", () => {
  it("a path no module declares is rejected", () => {
    expect(problemsOf({ homePath: "/reports" })).toEqual([
      "app.homePath: no enabled module has a page at /reports",
    ]);
  });

  it("a path under a route prefix without a nav item is rejected", () => {
    expect(problemsOf({ homePath: "/dashboard/stats" })).toEqual([
      "app.homePath: no enabled module has a page at /dashboard/stats",
    ]);
  });

  it("the dashboard nav href is accepted", () => {
    expect(problemsOf({ homePath: "/dashboard" })).toEqual([]);
  });

  it("a nav href hidden through config still counts as a page", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { account: { nav: { "account.home": { hidden: true } } } } },
      ),
    ).toEqual([]);
  });

  it("a nav href of a module disabled through config is rejected", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { account: { enabled: false } } },
      ),
    ).toEqual(["app.homePath: no enabled module has a page at /account"]);
  });

  it("the dashboard href is rejected when dashboard is disabled", () => {
    expect(
      problemsOf(
        { homePath: "/dashboard" },
        { modules: { dashboard: { enabled: false } } },
      ),
    ).toEqual(["app.homePath: no enabled module has a page at /dashboard"]);
  });
});

describe("appProblems: dashboard disabled without homePath", () => {
  it("names both modules.dashboard and app.homePath", () => {
    expect(
      appProblems(coreModules(), {
        modules: { dashboard: { enabled: false } },
      }),
    ).toEqual([
      "app.homePath: modules.dashboard is disabled; set app.homePath to a page of an enabled module",
    ]);
  });

  it("is accepted with homePath set to a page of an enabled module", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { dashboard: { enabled: false } } },
      ),
    ).toEqual([]);
  });
});

describe("appProblems: homePath must be open to every member", () => {
  it("an adminOnly module is restricted", () => {
    expect(problemsOf({ homePath: "/users" })).toEqual([
      "app.homePath: /users is restricted to some roles",
    ]);
  });

  it("a module with roles owner and admin is restricted", () => {
    expect(
      appProblems(
        [...coreModules(), reportsModule({ roles: ["owner", "admin"] })],
        {
          app: { homePath: "/reports" },
        },
      ),
    ).toEqual(["app.homePath: /reports is restricted to some roles"]);
  });

  it("a module with every organization role is open", () => {
    expect(
      appProblems(
        [
          ...coreModules(),
          reportsModule({ roles: ["owner", "admin", "member"] }),
        ],
        { app: { homePath: "/reports" } },
      ),
    ).toEqual([]);
  });

  it("a module with every organization role in another order is open", () => {
    expect(
      appProblems(
        [
          ...coreModules(),
          reportsModule({ roles: ["member", "admin", "owner"] }),
        ],
        { app: { homePath: "/reports" } },
      ),
    ).toEqual([]);
  });

  it("a module with multiOrgRoles owner only is restricted", () => {
    expect(
      appProblems(
        [...coreModules(), reportsModule({ multiOrgRoles: ["owner"] })],
        {
          app: { homePath: "/reports" },
        },
      ),
    ).toEqual(["app.homePath: /reports is restricted to some roles"]);
  });

  it("a module with every role in multiOrgRoles is open", () => {
    expect(
      appProblems(
        [
          ...coreModules(),
          reportsModule({ multiOrgRoles: ["owner", "admin", "member"] }),
        ],
        { app: { homePath: "/reports" } },
      ),
    ).toEqual([]);
  });

  it("a module with adminOnly false is open", () => {
    expect(
      appProblems([...coreModules(), reportsModule({ adminOnly: false })], {
        app: { homePath: "/reports" },
      }),
    ).toEqual([]);
  });

  it("an access override with roles owner restricts an open module", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { account: { access: { roles: ["owner"] } } } },
      ),
    ).toEqual(["app.homePath: /account is restricted to some roles"]);
  });

  it("an access override with multiOrgRoles admin restricts an open module", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { account: { access: { multiOrgRoles: ["admin"] } } } },
      ),
    ).toEqual(["app.homePath: /account is restricted to some roles"]);
  });

  it("an access override with adminOnly true restricts an open module", () => {
    expect(
      problemsOf(
        { homePath: "/account" },
        { modules: { account: { access: { adminOnly: true } } } },
      ),
    ).toEqual(["app.homePath: /account is restricted to some roles"]);
  });

  it("an access override with every role opens an adminOnly module", () => {
    expect(
      problemsOf(
        { homePath: "/users" },
        {
          modules: {
            users: { access: { roles: ["owner", "admin", "member"] } },
          },
        },
      ),
    ).toEqual([]);
  });

  it("the dashboard without any restriction is open", () => {
    expect(problemsOf({ homePath: "/dashboard" })).toEqual([]);
  });
});
