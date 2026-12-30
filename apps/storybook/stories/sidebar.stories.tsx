import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import {
  SidebarNav,
  type SidebarNavState,
} from "@/shared/components/sidebar-nav";

const TREE: SidebarNavState["tree"] = [
  {
    href: "/dashboard",
    labelPath: "dashboard.nav",
    icon: "layout-dashboard",
    order: 10,
  },
  { href: "/jobs", labelPath: "jobs.nav", icon: "list-checks", order: 20 },
  {
    id: "people",
    label: { en: "People", pl: "Osoby" },
    icon: "users",
    order: 30,
    entries: [
      { href: "/users", labelPath: "users.nav", icon: "users", order: 31 },
      {
        href: "/audit-log",
        labelPath: "audit-logs.nav",
        icon: "scroll-text",
        order: 32,
      },
    ],
  },
  {
    id: "integrations",
    label: { en: "Integrations", pl: "Integracje" },
    icon: "webhook",
    order: 40,
    entries: [
      {
        href: "/api-keys",
        labelPath: "api-keys.nav",
        icon: "key-round",
        order: 41,
      },
      {
        href: "/webhooks",
        labelPath: "webhooks.nav",
        icon: "webhook",
        order: 42,
      },
    ],
  },
];

interface AppNavigationProps {
  collapsed: boolean;
  activeHref: string;
  openGroups: string[];
}

function AppNavigation({
  collapsed,
  activeHref,
  openGroups,
}: AppNavigationProps) {
  const [open, setOpen] = useState(openGroups);
  const nav: SidebarNavState = {
    tree: TREE,
    activeHref,
    isGroupOpen: (id) => open.includes(id),
    toggleGroup: (id) =>
      setOpen((groups) =>
        groups.includes(id)
          ? groups.filter((group) => group !== id)
          : [...groups, id],
      ),
  };
  return (
    <div
      className={`flex h-96 flex-col p-4 text-sidebar-foreground [background:var(--sidebar-gradient)] ${collapsed ? "w-16" : "w-64"}`}
    >
      <SidebarNav nav={nav} collapsed={collapsed} onNavigate={() => {}} />
    </div>
  );
}

const meta = {
  title: "Layout/Sidebar",
  component: AppNavigation,
  args: { collapsed: false, activeHref: "/users", openGroups: ["people"] },
} satisfies Meta<typeof AppNavigation>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Wide: Story = {};
export const WideWithClosedGroups: Story = {
  args: { activeHref: "/dashboard", openGroups: [] },
};
export const Narrow: Story = { args: { collapsed: true } };
export const NarrowWithOpenGroup: Story = {
  args: { collapsed: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: /^(People|Osoby)$/ }),
    );
  },
};
