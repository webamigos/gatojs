import type { ComponentProps, ReactNode } from "react";
import {
  act,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import shareLinksEnglish from "@/features/share-links/i18n/en.json";
import shareLinksPolish from "@/features/share-links/i18n/pl.json";
import workflowsEnglish from "@/features/workflows/i18n/en.json";
import workflowsPolish from "@/features/workflows/i18n/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import type { OperationResult } from "@/shared/types/common";
import { TestIntlProvider } from "@/test/intl";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

export type Locale = "en" | "pl";
export type User = ReturnType<typeof userEvent.setup>;

type Command<T> = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<T>>;

export const MESSAGES = {
  en: {
    ...coreEnglish,
    quotes: english,
    "share-links": shareLinksEnglish,
    workflows: workflowsEnglish,
  },
  pl: {
    ...corePolish,
    quotes: polish,
    "share-links": shareLinksPolish,
    workflows: workflowsPolish,
  },
};

export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";
export const QUOTE_ID = "0190a000-0000-7000-8000-000000000001";
export const OTHER_QUOTE_ID = "0190a000-0000-7000-8000-000000000002";
export const NEW_QUOTE_ID = "0190a000-0000-7000-8000-000000000009";
export const NORTHWIND_ID = "0190a000-0000-7000-8000-000000000301";
export const CONTOSO_ID = "0190a000-0000-7000-8000-000000000302";
export const ANNA_ID = "0190a000-0000-7000-8000-000000000401";
export const EWA_ID = "0190a000-0000-7000-8000-000000000402";
export const OLGA_ID = "0190a000-0000-7000-8000-0000000000c1";
export const MARTA_ID = "0190a000-0000-7000-8000-0000000000c2";

export const OWNERS = [
  { value: MARTA_ID, label: "Marta Nowak" },
  { value: OLGA_ID, label: "Olga Owner" },
];

export const OLD_VERSION = "2027-03-01T10:00:00.123Z";
export const NEW_VERSION = "2027-03-01T10:05:00.000Z";

export const CHANGED_TEXT =
  "Somebody saved this record first. Your changes are not saved.";
export const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: CHANGED_TEXT,
};
export const CONNECTION_TEXT = "Connection error. Please try again.";

export const address = { params: new URLSearchParams() };

export const navigate = vi.fn<(href: string) => void>();
export const page = { refresh: () => undefined as void };
export const refresh = vi.fn(() => page.refresh());
export const toast = { success: vi.fn(), error: vi.fn() };

export const commands = {
  createQuote: vi.fn<Command<{ id: string }>>(),
  createVersion: vi.fn<Command<{ versionNumber: number }>>(),
  updateDraft: vi.fn<Command<void>>(),
  changeStatus: vi.fn<Command<StatusTransition>>(),
  sendQuote: vi.fn<Command<{ url: string }>>(),
  createLink: vi.fn<Command<{ url: string }>>(),
  closeLinks: vi.fn<Command<{ closed: number }>>(),
  answerQuote: vi.fn<Command<{ answeredOn: string }>>(),
  recordAnswer: vi.fn<Command<{ answeredOn: string }>>(),
  archiveQuote: vi.fn<Command<{ recordId: string }>>(),
  restoreQuote: vi.fn<Command<{ recordId: string }>>(),
  updateSettings: vi.fn<Command<void>>(),
};

export const commandFiles = {
  createQuote: { createQuoteCommand: commands.createQuote },
  createVersion: { createVersionCommand: commands.createVersion },
  updateDraft: { updateDraftCommand: commands.updateDraft },
  changeStatus: { changeStatusCommand: commands.changeStatus },
  sendQuote: { sendQuoteCommand: commands.sendQuote },
  createLink: { createLinkCommand: commands.createLink },
  closeLinks: { closeLinksCommand: commands.closeLinks },
  answerQuote: { answerQuote: commands.answerQuote },
  recordAnswer: { recordAnswerCommand: commands.recordAnswer },
  archiveQuote: { archiveQuoteCommand: commands.archiveQuote },
  restoreQuote: { restoreQuoteCommand: commands.restoreQuote },
  updateSettings: { updateSettingsCommand: commands.updateSettings },
};

export const routing = {
  useRouter: () => ({ push: navigate, replace: navigate, refresh }),
  usePathname: () => "/quotes",
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`NEXT_REDIRECT ${locale} ${href}`);
  },
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export function resetQuotesUi(): void {
  page.refresh = () => undefined;
  navigate.mockReset();
  refresh.mockClear();
  toast.success.mockReset();
  toast.error.mockReset();
  for (const command of Object.values(commands)) {
    command.mockReset().mockResolvedValue({ success: true });
  }
}

// WHY: the amounts are counted after a pause, so one second is too short on a busy machine.
export function prepareBrowser(): void {
  configure({ asyncUtilTimeout: 5_000 });
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
}

export interface AppOptions {
  locale?: Locale;
  serviceMode?: boolean;
}

export function inQuotesApp(
  content: ReactNode,
  { locale = "en", serviceMode = false }: AppOptions = {},
) {
  return (
    <TestIntlProvider
      locale={locale}
      timeZone="UTC"
      messages={MESSAGES[locale]}
    >
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Acme"
      >
        {content}
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

export function open(content: ReactNode, options: AppOptions = {}): User {
  render(inQuotesApp(content, options));
  return userEvent.setup();
}

export function openWithRefresh(
  content: () => ReactNode,
  options: AppOptions = {},
): User {
  const shown = () => inQuotesApp(content(), options);
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

export function answerLater<T>(command: {
  mockReturnValueOnce: (answer: Promise<OperationResult<T>>) => unknown;
}): (answer: OperationResult<T>) => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<OperationResult<T>>();
  command.mockReturnValueOnce(promise);
  return (answer) => act(async () => resolve(answer));
}

export function textbox(name: string | RegExp): HTMLElement {
  return screen.getByRole("textbox", { name });
}

export function combobox(name: string | RegExp): HTMLElement {
  return screen.getByRole("combobox", { name });
}

export function button(name: string | RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

export function radio(name: string | RegExp): HTMLElement {
  return screen.getByRole("radio", { name });
}

export function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

export async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

export async function chooseIn(
  user: User,
  field: HTMLElement,
  typed: string,
  option: string | RegExp = typed,
) {
  await user.clear(field);
  await user.type(field, typed);
  await user.click(await screen.findByRole("option", { name: option }));
  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
}

export function shownLines(container: HTMLElement): string[] {
  const copy = container.cloneNode(true);
  copy.normalize();
  const texts = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const lines: string[] = [];
  while (texts.nextNode()) {
    lines.push(...(texts.currentNode.textContent ?? "").split("\n"));
  }
  return lines.map((line) => line.trim()).filter((line) => line !== "");
}

export function asksBeforeLeaving(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  act(() => {
    window.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

export function itemRow(number: number) {
  return within(screen.getByRole("group", { name: `Item ${number}` }));
}

export function productOf(number: number): HTMLElement {
  return itemRow(number).getByRole("combobox", { name: /^Product/ });
}

export function fieldOf(number: number, name: RegExp): HTMLElement {
  return itemRow(number).getByRole("textbox", { name });
}
