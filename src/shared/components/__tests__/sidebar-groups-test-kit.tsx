import type { ComponentProps } from "react";
import { act, render, screen, within } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { AppSidebar, MobileHeader, SidebarProvider } from "../app-sidebar";
import { messages, OWNER, setPath } from "./sidebar-groups-fixture";

export const CLOSED_COOKIE =
  "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%5D%7D";
export const SETTINGS_COOKIE =
  "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22settings%22%5D%7D";
export const RECORDS_COOKIE =
  "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22records%22%5D%7D";
export const NARROW_COOKIE =
  "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D";
export const NARROW_SETTINGS_COOKIE =
  "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%22settings%22%5D%7D";

interface PageOptions {
  saved?: ComponentProps<typeof SidebarProvider>["saved"];
  accessContext?: ComponentProps<typeof AppSidebar>["accessContext"];
  locale?: "en" | "pl" | "de";
}

export function page({
  saved,
  accessContext = OWNER,
  locale = "en",
}: PageOptions = {}) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={messages[locale === "pl" ? "pl" : "en"]}
    >
      <SidebarProvider saved={saved}>
        <MobileHeader />
        <AppSidebar
          accessContext={accessContext}
          userName="Ann Smith"
          userEmail="ann@acme.example"
        />
      </SidebarProvider>
    </TestIntlProvider>
  );
}

export function open(path: string, options?: PageOptions) {
  setPath(path);
  return render(page(options));
}

export function goTo(path: string) {
  act(() => setPath(path));
}

export function menu(): HTMLElement {
  return screen.getByRole("navigation");
}

export function rows(navigation: HTMLElement = menu()): (string | null)[] {
  const visible = new Set([
    ...within(navigation).queryAllByRole("link"),
    ...within(navigation).queryAllByRole("button"),
  ]);
  return Array.from(navigation.querySelectorAll<HTMLElement>("a, button"))
    .filter((element) => visible.has(element))
    .map((element) => element.textContent);
}

export function group(
  name: string,
  navigation: HTMLElement = menu(),
): HTMLElement {
  return within(navigation).getByRole("button", { name });
}

export function controlledList(button: HTMLElement): HTMLElement {
  const id = button.getAttribute("aria-controls");
  const list = id === null ? null : document.getElementById(id);
  if (list === null) {
    throw new Error("aria-controls names no element of the page");
  }
  return list;
}

export function cookies(): string[] {
  return document.cookie === "" ? [] : document.cookie.split("; ");
}

export function forgetCookies(): void {
  for (const cookie of cookies()) {
    document.cookie = `${cookie.split("=")[0]}=; Path=/; Max-Age=0`;
  }
}
