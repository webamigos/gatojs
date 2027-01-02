import type { ComponentProps, ReactNode } from "react";
import { act, screen } from "@testing-library/react";
import { vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import type { OperationResult } from "@/shared/types/common";
import { TestIntlProvider } from "@/test/intl";
import type { CompanyDetails } from "../../contracts/company.types";
import type { FollowUpChoices } from "../../contracts/follow-up.types";
import type { PersonDetails } from "../../contracts/person.types";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

export type Locale = "en" | "pl";

type Command<T> = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<T>>;

export const MESSAGES = {
  en: { ...coreEnglish, contacts: english },
  pl: { ...corePolish, contacts: polish },
};

export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";
export const COMPANY_ID = "0190a000-0000-7000-8000-000000000001";
export const OTHER_COMPANY_ID = "0190a000-0000-7000-8000-000000000002";
export const MARTA_ID = "0190a000-0000-7000-8000-0000000000b1";
export const JAN_ID = "0190a000-0000-7000-8000-0000000000b2";
export const FORMER_ID = "0190a000-0000-7000-8000-0000000000b3";

export const PARTNERS_ID = "0190a000-0000-7000-8000-0000000000d1";
export const RESELLERS_ID = "0190a000-0000-7000-8000-0000000000d2";
export const ANNA_ID = "0190a000-0000-7000-8000-0000000000e1";
export const PIOTR_ID = "0190a000-0000-7000-8000-0000000000e2";

export const GROUPS = [
  { value: PARTNERS_ID, label: "Partners" },
  { value: RESELLERS_ID, label: "Resellers" },
];

export const OWNERS = [
  { value: JAN_ID, label: "Jan Kowalski" },
  { value: MARTA_ID, label: "Marta Nowak" },
];

export const QUOTE_SENT_ID = "0190a000-0000-7000-8000-0000000000a1";
export const NO_ANSWER_ID = "0190a000-0000-7000-8000-0000000000a2";

export const CHOICES: FollowUpChoices = {
  userId: MARTA_ID,
  people: OWNERS,
  reasons: [
    { value: NO_ANSWER_ID, label: "No answer" },
    { value: QUOTE_SENT_ID, label: "Quote sent" },
  ],
};

export const NORTHWIND: CompanyDetails = {
  id: COMPANY_ID,
  version: "2027-03-01T10:00:00.123Z",
  name: "Northwind Traders",
  country: "PL",
  identifierType: "other",
  identifierValue: "ABC/1",
  street: "Długa 1",
  postalCode: "80-001",
  city: "Gdańsk",
  email: "office@mail.test",
  phone: "+48 600 100 200",
  website: "https://northwind.example",
  ownerId: MARTA_ID,
  owner: { value: MARTA_ID, label: "Marta Nowak" },
  groupId: PARTNERS_ID,
  group: { value: PARTNERS_ID, label: "Partners" },
  archivedAt: null,
  duplicateOf: null,
};

export const ONLY_A_NAME: CompanyDetails = {
  id: COMPANY_ID,
  version: "2027-03-01T10:00:00.123Z",
  name: "Northwind Traders",
  country: null,
  identifierType: null,
  identifierValue: null,
  street: null,
  postalCode: null,
  city: null,
  email: null,
  phone: null,
  website: null,
  ownerId: null,
  owner: null,
  groupId: null,
  group: null,
  archivedAt: null,
  duplicateOf: null,
};

export const ANNA: PersonDetails = {
  id: ANNA_ID,
  version: "2027-03-02T09:00:00.456Z",
  name: "Anna Zielińska",
  firstName: "Anna",
  lastName: "Zielińska",
  email: "anna@mail.test",
  phone: "+48 600 300 400",
  street: null,
  postalCode: null,
  city: null,
  country: null,
  companies: [],
  archivedAt: null,
  erasedAt: null,
  entryCount: 0,
};

export const navigate = vi.fn<(href: string) => void>();
export const page = { refresh: () => undefined as void };
export const refresh = vi.fn(() => page.refresh());
export const toast = { success: vi.fn(), error: vi.fn() };

export const commands = {
  create: vi.fn<Command<{ id: string }>>(),
  update: vi.fn<Command<void>>(),
  archive: vi.fn<Command<{ recordId: string }>>(),
  restore: vi.fn<Command<{ recordId: string }>>(),
  createPerson: vi.fn<Command<{ id: string }>>(),
  updatePerson: vi.fn<Command<void>>(),
  archivePerson: vi.fn<Command<{ recordId: string }>>(),
  restorePerson: vi.fn<Command<{ recordId: string }>>(),
  erasePerson: vi.fn<Command<void>>(),
  linkPerson: vi.fn<Command<void>>(),
  unlinkPerson: vi.fn<Command<void>>(),
  setPrimary: vi.fn<Command<void>>(),
  addEntry: vi.fn<Command<{ id: string }>>(),
  updateEntry: vi.fn<Command<void>>(),
  deleteEntry: vi.fn<Command<void>>(),
  addFollowUp: vi.fn<Command<{ id: string }>>(),
  updateFollowUp: vi.fn<Command<void>>(),
  closeFollowUp: vi.fn<Command<void>>(),
  saveReason: vi.fn<Command<{ id: string }>>(),
  addReasons: vi.fn<Command<{ added: number }>>(),
  deleteReason: vi.fn<Command<void>>(),
  saveGroup: vi.fn<Command<{ id: string }>>(),
  deleteGroup: vi.fn<Command<void>>(),
};

export const routing = {
  useRouter: () => ({ push: navigate, replace: navigate, refresh }),
  usePathname: () => "/contacts/companies",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export function resetContactsUi(): void {
  page.refresh = () => undefined;
  navigate.mockReset();
  refresh.mockClear();
  toast.success.mockReset();
  toast.error.mockReset();
  for (const command of Object.values(commands)) {
    command.mockReset().mockResolvedValue({ success: true });
  }
}

export function prepareBrowser(): void {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
}

export function inContactsApp(
  content: ReactNode,
  {
    locale = "en",
    serviceMode = false,
    timezone = "UTC",
  }: { locale?: Locale; serviceMode?: boolean; timezone?: string } = {},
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
        <TimezoneProvider timezone={timezone}>{content}</TimezoneProvider>
      </ServiceModeProvider>
    </TestIntlProvider>
  );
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

export function combobox(name: string): HTMLElement {
  return screen.getByRole("combobox", { name });
}

export function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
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
