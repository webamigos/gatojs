import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import accountEn from "@/features/account/i18n/en.json";
import accountPl from "@/features/account/i18n/pl.json";
import dashboardEn from "@/features/dashboard/i18n/en.json";
import dashboardPl from "@/features/dashboard/i18n/pl.json";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

const { gatoConfig } = vi.hoisted(() => ({ gatoConfig: {} as GatoConfig }));

vi.mock("@/i18n/routing", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn() },
}));
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  return {
    ...original,
    clientModules: original.clientModules.filter((moduleDef) =>
      ["account", "dashboard"].includes(moduleDef.key),
    ),
    gatoBranding: {},
  };
});
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Sidebar Test Project", slug: "sidebar-test-project" },
}));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));

import { AppSidebar, MobileHeader, SidebarProvider } from "../app-sidebar";

const MESSAGES = {
  en: { ...coreEn, account: accountEn, dashboard: dashboardEn },
  pl: { ...corePl, account: accountPl, dashboard: dashboardPl },
};

const NARROW = { collapsed: true, openGroups: [] };

const NARROW_COOKIE =
  "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D";
const WIDE_COOKIE =
  "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%5D%7D";
const NARROW_COOKIE_WITH_SETTINGS =
  "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%22settings%22%5D%7D";
const WIDE_COOKIE_WITH_SETTINGS =
  "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22settings%22%5D%7D";

type Saved = React.ComponentProps<typeof SidebarProvider>["saved"];

function page(saved?: Saved, locale: "en" | "pl" = "en") {
  return (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <SidebarProvider saved={saved}>
        <MobileHeader />
        <AppSidebar
          accessContext={{
            userRole: "user",
            orgRole: "member",
            multiOrg: false,
          }}
          userName="Ann Smith"
          userEmail="ann@acme.example"
          footer={<p>Footer of a module</p>}
        />
      </SidebarProvider>
    </TestIntlProvider>
  );
}

function linkTexts(sidebar: HTMLElement) {
  return within(sidebar)
    .getAllByRole("link")
    .map((link) => link.textContent);
}

function cookies(): string[] {
  return document.cookie === "" ? [] : document.cookie.split("; ");
}

function forgetCookies() {
  for (const cookie of cookies()) {
    document.cookie = `${cookie.split("=")[0]}=; Path=/; Max-Age=0`;
  }
}

function clickButton(name: string) {
  return userEvent.click(screen.getByRole("button", { name }));
}

beforeEach(forgetCookies);
afterEach(forgetCookies);

describe("the width of the sidebar", () => {
  it("without a saved state shows the labels and writes no cookie", () => {
    render(page());

    const sidebar = screen.getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["Dashboard", "Account"]);
    expect(
      within(sidebar).getByRole("button", { name: "Collapse menu" }),
    ).toBeInTheDocument();
    expect(cookies()).toEqual([]);
  });

  it("a saved narrow sidebar shows only icons and writes no cookie", () => {
    render(page(NARROW));

    const sidebar = screen.getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["", ""]);
    expect(
      within(sidebar).getByRole("button", { name: "Expand menu" }),
    ).toBeInTheDocument();
    expect(cookies()).toEqual([]);
  });

  it("Collapse menu leaves only icons with names, and the cookie remembers it", async () => {
    render(page());

    await clickButton("Collapse menu");

    const sidebar = screen.getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["", ""]);
    expect(
      within(sidebar).getByRole("link", { name: "Dashboard" }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByRole("button", { name: "Expand menu" }),
    ).toBeInTheDocument();
    expect(cookies()).toEqual([NARROW_COOKIE]);
  });

  it("Expand menu on a saved narrow sidebar shows the labels, and the cookie remembers it", async () => {
    render(page(NARROW));

    await clickButton("Expand menu");

    const sidebar = screen.getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["Dashboard", "Account"]);
    expect(
      within(sidebar).getByRole("button", { name: "Collapse menu" }),
    ).toBeInTheDocument();
    expect(cookies()).toEqual([WIDE_COOKIE]);
  });

  it("the cookie follows every change of the width", async () => {
    render(page());

    await clickButton("Collapse menu");
    expect(cookies()).toEqual([NARROW_COOKIE]);
    await clickButton("Expand menu");
    expect(cookies()).toEqual([WIDE_COOKIE]);
    await clickButton("Collapse menu");
    expect(cookies()).toEqual([NARROW_COOKIE]);
  });

  it("the cookie is written for a year and for every path", async () => {
    const written = vi.spyOn(document, "cookie", "set");
    onTestFinished(() => written.mockRestore());
    render(page());

    await clickButton("Collapse menu");

    expect(written.mock.calls).toEqual([
      [
        "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D; Path=/; Max-Age=31536000; SameSite=Lax",
      ],
    ]);
  });

  it("a change of the width keeps the other cookies", async () => {
    document.cookie = "NEXT_LOCALE=en; Path=/";
    document.cookie = "sidebar-other=1; Path=/";
    render(page());

    await clickButton("Collapse menu");

    expect(cookies()).toEqual([
      "NEXT_LOCALE=en",
      "sidebar-other=1",
      NARROW_COOKIE,
    ]);
  });

  it("a change of the width keeps the opened groups", async () => {
    gatoConfig.navGroups = {
      settings: {
        label: { en: "Settings", pl: "Ustawienia" },
        icon: "settings",
        order: 90,
        items: ["account.home"],
      },
    };
    onTestFinished(() => {
      delete gatoConfig.navGroups;
    });
    render(page({ collapsed: false, openGroups: ["settings"] }));

    await clickButton("Collapse menu");
    expect(cookies()).toEqual([NARROW_COOKIE_WITH_SETTINGS]);
    await clickButton("Expand menu");
    expect(cookies()).toEqual([WIDE_COOKIE_WITH_SETTINGS]);
  });

  it("a change of the width forgets the opened groups when the config has no groups", async () => {
    render(page({ collapsed: false, openGroups: ["settings"] }));

    await clickButton("Collapse menu");

    expect(cookies()).toEqual([
      "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D",
    ]);
  });

  it("the narrow HTML from the server stays narrow in the browser, without a mismatch", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    onTestFinished(() => container.remove());
    container.innerHTML = renderToString(page(NARROW));
    const sidebar = within(container).getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["", ""]);

    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page(NARROW), { onRecoverableError }),
    );

    expect(linkTexts(within(container).getByRole("complementary"))).toEqual([
      "",
      "",
    ]);
    expect(onRecoverableError).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });
});

describe("the drawer of a narrow sidebar", () => {
  function drawer() {
    const sidebars = screen.getAllByRole("complementary");
    expect(sidebars).toHaveLength(2);
    return sidebars[1];
  }

  it("has the labels, the name of the app, the user and the footer", async () => {
    render(page(NARROW));

    await clickButton("Open menu");

    const content = within(drawer());
    expect(linkTexts(drawer())).toEqual(["Dashboard", "Account"]);
    expect(
      content.getByRole("heading", { name: "Sidebar Test Project" }),
    ).toBeInTheDocument();
    expect(content.getByText("Ann Smith")).toBeInTheDocument();
    expect(content.getByText("Footer of a module")).toBeInTheDocument();
    expect(
      content.getByRole("button", { name: "Close menu" }),
    ).toBeInTheDocument();
  });

  it("has the labels also when the person narrowed the sidebar in this visit", async () => {
    render(page());

    await clickButton("Collapse menu");
    await clickButton("Open menu");

    expect(linkTexts(drawer())).toEqual(["Dashboard", "Account"]);
  });

  it("Close menu closes it, leaves the sidebar narrow and writes no cookie", async () => {
    render(page(NARROW));

    await clickButton("Open menu");
    await userEvent.click(
      within(drawer()).getByRole("button", { name: "Close menu" }),
    );

    const sidebar = screen.getByRole("complementary");
    expect(linkTexts(sidebar)).toEqual(["", ""]);
    expect(
      within(sidebar).getByRole("button", { name: "Expand menu" }),
    ).toBeInTheDocument();
    expect(cookies()).toEqual([]);
  });

  it("of a wide sidebar closes and leaves the sidebar wide", async () => {
    render(page());

    await clickButton("Open menu");
    expect(linkTexts(drawer())).toEqual(["Dashboard", "Account"]);
    await userEvent.click(
      within(drawer()).getByRole("button", { name: "Close menu" }),
    );

    expect(linkTexts(screen.getByRole("complementary"))).toEqual([
      "Dashboard",
      "Account",
    ]);
    expect(cookies()).toEqual([]);
  });
});

describe("the name of the navigation", () => {
  it.each([
    ["en", "Main menu"],
    ["pl", "Menu główne"],
  ] as const)("in %s is %s", (locale, name) => {
    render(page(undefined, locale));

    expect(screen.getByRole("navigation", { name })).toBeInTheDocument();
  });

  it("is the same in a narrow sidebar", () => {
    render(page(NARROW));

    expect(
      screen.getByRole("navigation", { name: "Main menu" }),
    ).toBeInTheDocument();
  });
});
