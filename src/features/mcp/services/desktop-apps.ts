import type { DesktopApp } from "../contracts/connect.types";

interface DesktopCallback {
  address: string;
  app: DesktopApp;
}

// WHY: any program can claim a custom scheme, so an address is listed one by one and compared as text.
export const DESKTOP_CALLBACKS: readonly DesktopCallback[] = [
  { address: "cursor://anysphere.cursor-mcp/oauth/callback", app: "Cursor" },
];

export function desktopAppAt(uri: unknown): DesktopApp | null {
  return DESKTOP_CALLBACKS.find(({ address }) => address === uri)?.app ?? null;
}
