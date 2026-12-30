import fs from "node:fs";
import path from "node:path";
import type { Root } from "postcss";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  compileTheme,
  contrast,
  parseColor,
  textColorOn,
  type Theme,
  tokenOn,
} from "@/test/theme-css";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./sidebar-groups-fixture")).routing,
);
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn() },
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./sidebar-groups-fixture")).fixtureModules,
}));
vi.mock("@/nav-icons.generated", () => ({
  navIcons: { settings: () => <svg data-icon="settings" /> },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Sidebar Test Project", slug: "sidebar-test-project" },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("./sidebar-groups-fixture")).gatoConfig,
}));

import { forgetCookies, group, menu, open } from "./sidebar-groups-test-kit";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const sources = [
  "src/components/ui/popover.tsx",
  ...fs
    .readdirSync(path.join(repoRoot, "src/shared/components"))
    .filter((file) => /^(app-)?sidebar.*\.tsx$/.test(file))
    .map((file) => `src/shared/components/${file}`),
];

const setTheme = (theme: Theme) =>
  document.documentElement.classList.toggle("dark", theme === "dark");

let css: Root;

beforeAll(async () => {
  css = await compileTheme({ sources });
}, 60_000);
beforeEach(forgetCookies);
afterEach(() => {
  forgetCookies();
  setTheme("light");
});

describe.each<Theme>(["light", "dark"])("the groups in %s", (theme) => {
  it("the name of a group and its links have a contrast of at least 4.5 in the wide sidebar", () => {
    setTheme(theme);
    open("/dashboard", {
      saved: { collapsed: false, openGroups: ["settings"] },
    });
    const surface = parseColor(tokenOn(css, menu(), "--sidebar"));

    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    for (const text of ["Settings", "Records", "Users"]) {
      expect(
        contrast(textColorOn(css, screen.getByText(text)), surface),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the small menu has a contrast of at least 4.5 on its own background", async () => {
    setTheme(theme);
    open("/dashboard", { saved: { collapsed: true, openGroups: [] } });

    await userEvent.click(group("Settings"));
    const heading = await screen.findByRole("heading", { name: "Settings" });
    const surface = parseColor(tokenOn(css, heading, "--popover"));

    for (const text of [heading, screen.getByText("Users")]) {
      expect(contrast(textColorOn(css, text), surface)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
