import * as z from "zod/mini";

export interface SidebarState {
  collapsed: boolean;
  openGroups: string[];
}

export const SIDEBAR_COOKIE = "sidebar";

export const DEFAULT_SIDEBAR_STATE: SidebarState = {
  collapsed: false,
  openGroups: [],
};

const ONE_YEAR_S = 31_536_000;

const sidebarStateSchema = z.object({
  collapsed: z.boolean(),
  openGroups: z.array(z.string()),
});

export function sidebarCookie({ collapsed, openGroups }: SidebarState): string {
  const value = encodeURIComponent(JSON.stringify({ collapsed, openGroups }));
  return `${SIDEBAR_COOKIE}=${value}; Path=/; Max-Age=${ONE_YEAR_S}; SameSite=Lax`;
}

export function parseSidebarState(raw: string | undefined): SidebarState {
  if (!raw) {
    return DEFAULT_SIDEBAR_STATE;
  }
  try {
    const parsed = sidebarStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SIDEBAR_STATE;
  } catch {
    return DEFAULT_SIDEBAR_STATE;
  }
}
