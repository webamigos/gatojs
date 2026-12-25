import { act, render, screen } from "@testing-library/react";
import postcss, { type Root } from "postcss";
import { toast } from "sonner";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import coreMessages from "@/app/messages/en.json";
import usersMessages from "@/features/users/i18n/en.json";
import { TestIntlProvider } from "@/test/intl";
import {
  type Theme,
  colorOn,
  compileTheme,
  contrast,
  over,
  parseColor,
  textColorOn,
  toHex,
  tokenOn,
} from "@/test/theme-css";

vi.mock("@/i18n/routing", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn(), admin: { stopImpersonating: vi.fn() } },
}));
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModules: [],
  gatoBranding: {},
}));

import { Toaster } from "@/components/ui/sonner";
import { ImpersonationBanner } from "@/features/users/components/impersonation-banner";
import { AppSidebar, SidebarProvider } from "@/shared/components/app-sidebar";
import { ServiceModeBanner } from "@/shared/components/service-mode/service-mode-banner";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";

const sources = [
  "src/components/ui/sonner.tsx",
  "src/features/users/components/impersonation-banner.tsx",
  "src/shared/components/app-sidebar.tsx",
  "src/shared/components/service-mode/service-mode-banner.tsx",
];
const classes = "text-muted-foreground text-foreground";

const messages = { ...coreMessages, users: usersMessages };

const setTheme = (theme: Theme) =>
  document.documentElement.classList.toggle("dark", theme === "dark");

const withSonnerStyles = (css: Root): Root => {
  const injected = [...document.head.querySelectorAll("style")]
    .map((style) => style.textContent ?? "")
    .filter((text) => text.includes("[data-sonner-toaster]"));
  expect(injected).toHaveLength(1);
  return postcss.root({
    nodes: [...postcss.parse(injected[0]).nodes, ...css.clone().nodes],
  });
};

const renderToast = async (theme: Theme, type: "error" | "warning") => {
  setTheme(theme);
  render(<Toaster theme={theme} />);
  act(() => {
    toast[type]("Saved");
  });
  const item = (await screen.findByText("Saved")).closest(
    "[data-sonner-toast]",
  );
  const toaster = item?.closest("[data-sonner-toaster]");
  const icon = item?.querySelector("[data-icon] svg");
  if (!toaster || !icon) {
    throw new Error("The toast has no toaster or no icon");
  }
  return { toaster, icon };
};

const renderSidebar = (theme: Theme) => {
  setTheme(theme);
  const content = (place: string) => (
    <p>
      <span className="text-muted-foreground">{place} muted</span>
      <span className="text-foreground">{place} strong</span>
    </p>
  );
  render(
    <TestIntlProvider locale="en" messages={messages}>
      <SidebarProvider>
        <AppSidebar
          accessContext={{
            userRole: "user",
            orgRole: "member",
            multiOrg: false,
          }}
          userName="Ann Smith"
          userEmail="ann@example.com"
          organizationSwitcher={content("switcher")}
          footer={content("footer")}
        />
      </SidebarProvider>
    </TestIntlProvider>,
  );
};

afterEach(() => {
  toast.dismiss();
  setTheme("light");
});

describe("rendered style helper", () => {
  const css = postcss.parse(
    `:root { --ink: #111111; --copy: var(--ink); }
    .dark { --ink: #222222; }
    @layer base { a { color: inherit; } }
    .plain { color: var(--ink); }
    .dark\\:other:is(.dark *) { color: #333333; }
    @media (hover: hover) { .plain { color: #444444; } }`,
  );

  it("reads a token redefined by an ancestor and keeps a token computed above it", () => {
    render(
      <div style={{ "--ink": "#555555" } as React.CSSProperties}>
        <p className="plain">
          <a href="#text">Text</a>
        </p>
      </div>,
    );
    const link = screen.getByText("Text");

    expect(toHex(textColorOn(css, link))).toBe("#555555");
    expect(tokenOn(css, link, "--copy")).toBe("#111111");
  });

  it("applies a dark variant only in dark", () => {
    render(<p className="plain dark:other">Text</p>);
    const text = screen.getByText("Text");

    expect(toHex(textColorOn(css, text))).toBe("#111111");
    setTheme("dark");
    expect(toHex(textColorOn(css, text))).toBe("#333333");
  });

  it("refuses a token that refers to itself on the same element", () => {
    render(
      <p style={{ "--ink": "var(--ink)" } as React.CSSProperties}>Text</p>,
    );

    expect(() => tokenOn(css, screen.getByText("Text"), "--ink")).toThrow(
      "--ink refers to itself",
    );
  });
});

describe("shipped theme on rendered components", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({ classes, sources });
  }, 60_000);

  describe.each<Theme>(["light", "dark"])("%s", (theme) => {
    it.each(["--card", "--background"])(
      "the service mode banner over %s has a contrast of at least 4.5",
      (surface) => {
        setTheme(theme);
        render(
          <TestIntlProvider locale="en" messages={messages}>
            <ServiceModeProvider
              active
              organizationId="org-7"
              organizationName="Acme"
            >
              <ServiceModeBanner />
            </ServiceModeProvider>
          </TestIntlProvider>,
        );
        const banner = screen.getByRole("status");
        const background = over(
          colorOn(css, banner, "background-color"),
          parseColor(tokenOn(css, banner, surface)),
        );

        expect(
          contrast(textColorOn(css, screen.getByText(/Acme/)), background),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );

    it.each(["--card", "--background"])(
      "the impersonation banner over %s has a contrast of at least 4.5",
      (surface) => {
        setTheme(theme);
        render(
          <TestIntlProvider locale="en" messages={messages}>
            <ImpersonationBanner
              active
              userName="Ann Smith"
              reason="TICKET-42"
              expiresAt="2099-01-01T00:00:00.000Z"
            />
          </TestIntlProvider>,
        );
        const banner = screen.getByRole("status");
        const background = over(
          colorOn(css, banner, "background-color"),
          parseColor(tokenOn(css, banner, surface)),
        );

        expect(
          contrast(textColorOn(css, screen.getByText(/TICKET-42/)), background),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );

    it.each(["footer muted", "footer strong"])(
      "the %s text of the sidebar has a contrast of at least 4.5 on --sidebar and on both ends of its gradient",
      (name) => {
        renderSidebar(theme);
        const text = screen.getByText(name);
        const aside = text.closest("aside") as Element;
        const [start, end, ...others] = tokenOn(
          css,
          aside,
          "--sidebar-gradient",
        ).match(/#[\da-f]{6}/g) as string[];
        const color = textColorOn(css, text);

        expect(others).toEqual([]);
        for (const surface of [tokenOn(css, aside, "--sidebar"), start, end]) {
          expect(contrast(color, parseColor(surface))).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      },
    );

    it.each(["error", "warning"] as const)(
      "the icon of the %s toast has a contrast of at least 4.5 on --popover",
      async (type) => {
        const { icon } = await renderToast(theme, type);
        const styles = withSonnerStyles(css);

        expect(
          contrast(
            colorOn(styles, icon, "color"),
            parseColor(tokenOn(styles, icon, "--popover")),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );

    it.each(["error", "warning"] as const)(
      "the coloured %s toast has a contrast of at least 4.5 between its text and its background",
      async (type) => {
        const { toaster } = await renderToast(theme, type);
        const styles = withSonnerStyles(css);

        expect(
          contrast(
            parseColor(tokenOn(styles, toaster, `--${type}-text`)),
            parseColor(tokenOn(styles, toaster, `--${type}-bg`)),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );
  });

  it.each<[Theme, string, string]>([
    ["light", "#5f6b7e", "#0d1726"],
    ["dark", "#8a97ab", "#e8edf6"],
  ])(
    "in %s, the content of the sidebar outside the footer keeps %s and %s",
    (theme, muted, strong) => {
      renderSidebar(theme);

      expect(toHex(textColorOn(css, screen.getByText("switcher muted")))).toBe(
        muted,
      );
      expect(toHex(textColorOn(css, screen.getByText("switcher strong")))).toBe(
        strong,
      );
    },
  );
});

describe("project text tokens in the toaster", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({
      classes,
      sources,
      projectTheme:
        ":root, .dark { --destructive-text: #00ff00; --warning-text: #0000ff; }\n",
    });
  }, 60_000);

  it.each<[Theme, "error" | "warning", string]>([
    ["light", "error", "#00ff00"],
    ["dark", "error", "#00ff00"],
    ["light", "warning", "#0000ff"],
    ["dark", "warning", "#0000ff"],
  ])(
    "in %s, the icon and the text of the %s toast are %s",
    async (theme, type, expected) => {
      const { toaster, icon } = await renderToast(theme, type);
      const styles = withSonnerStyles(css);

      expect(toHex(colorOn(styles, icon, "color"))).toBe(expected);
      expect(tokenOn(styles, toaster, `--${type}-text`)).toBe(expected);
    },
  );
});
