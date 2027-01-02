import type { ComponentProps, ReactNode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import workflowsEnglish from "@/features/workflows/i18n/en.json";
import workflowsPolish from "@/features/workflows/i18n/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import type { OperationResult } from "@/shared/types/common";
import { TestIntlProvider } from "@/test/intl";
import type {
  InquiryFormDetails,
  InquiryFormRow,
  PublicForm,
} from "../../contracts/form.types";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

export type Locale = "en" | "pl";
export type User = ReturnType<typeof userEvent.setup>;

type Command<T> = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<T>>;

export const MESSAGES = {
  en: { ...coreEnglish, workflows: workflowsEnglish, inquiries: english },
  pl: { ...corePolish, workflows: workflowsPolish, inquiries: polish },
};

export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";
export const FORM_ID = "0190a000-0000-7000-8000-000000000001";
export const OTHER_FORM_ID = "0190a000-0000-7000-8000-000000000002";
export const NEW_FORM_ID = "0190a000-0000-7000-8000-000000000009";

export const OLGA_ID = "0190a000-0000-7000-8000-0000000000c1";
export const MARTA_ID = "0190a000-0000-7000-8000-0000000000c2";
export const STRANGER_ID = "0190a000-0000-7000-8000-0000000000c9";

export const MEMBERS = [
  { value: OLGA_ID, label: "Olga Owner" },
  { value: MARTA_ID, label: "Marta Nowak" },
];

export const OLD_VERSION = "2027-03-01T10:00:00.123Z";
export const NEW_VERSION = "2027-03-01T10:05:00.000Z";

export const ADDRESS = "AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw";
export const FORM_URL =
  "https://app.example.com/forms/AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw";

export const CONFIRMATION = {
  serviceModeConfirmed: true,
  organizationId: "0190a000-0000-7000-8000-00000000000a",
};

export const WEBSITE: InquiryFormDetails = {
  id: FORM_ID,
  version: OLD_VERSION,
  url: FORM_URL,
  isOpen: true,
  title: "Website",
  introduction: "Tell us what you need",
  consentText: "I agree to everything",
  locale: "en",
  nameField: "optional",
  phoneField: "off",
  companyField: "required",
  isConfirmationOn: false,
  notifiedUserIds: [MARTA_ID],
};

export const OPEN_ROW: InquiryFormRow = {
  id: FORM_ID,
  title: "Website",
  url: FORM_URL,
  isOpen: true,
};

export const CLOSED_ROW: InquiryFormRow = {
  id: OTHER_FORM_ID,
  title: "Old fair",
  url: "https://app.example.com/forms/second",
  isOpen: false,
};

export const PUBLIC_FORM: PublicForm = {
  organizationName: "Acme",
  version: OLD_VERSION,
  openedAt: 1772359200000,
  title: "Ask for an offer",
  introduction: "Tell us what you need",
  consentText: "I agree to everything",
  locale: "en",
  nameField: "optional",
  phoneField: "optional",
  companyField: "optional",
};

export const CHANGED_TEXT =
  "Somebody saved this record first. Your changes are not saved.";
export const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: CHANGED_TEXT,
};
export const DENIED_TEXT = "You do not have permission";
export const DENIED = {
  success: false,
  code: "core.denied",
  error: DENIED_TEXT,
};
export const CONNECTION_TEXT = "Connection error. Please try again.";

export const address = { params: new URLSearchParams() };
export const navigation = { useSearchParams: () => address.params };

export const navigate = vi.fn<(href: string) => void>();
export const page = { refresh: () => undefined as void };
export const refresh = vi.fn(() => page.refresh());
export const toast = { success: vi.fn(), error: vi.fn() };
export const sonner = { toast };

export const commands = {
  createForm: vi.fn<Command<{ id: string }>>(),
  updateForm: vi.fn<Command<void>>(),
  changeAddress: vi.fn<Command<void>>(),
  closeForm: vi.fn<Command<void>>(),
  openForm: vi.fn<Command<void>>(),
  changeStatus: vi.fn<Command<never>>(),
  assignInquiry: vi.fn<Command<void>>(),
  saveNote: vi.fn<Command<void>>(),
  linkContact: vi.fn<Command<void>>(),
  createContact: vi.fn<Command<void>>(),
  updateSettings: vi.fn<Command<void>>(),
  submitInquiry:
    vi.fn<
      (
        address: unknown,
        input: Record<string, unknown>,
      ) => Promise<OperationResult<void>>
    >(),
};

export const commandFiles = {
  createForm: { createFormCommand: commands.createForm },
  updateForm: { updateFormCommand: commands.updateForm },
  changeAddress: { changeFormAddressCommand: commands.changeAddress },
  closeForm: { closeFormCommand: commands.closeForm },
  openForm: { openFormCommand: commands.openForm },
  changeStatus: { changeStatusCommand: commands.changeStatus },
  assignInquiry: { assignInquiryCommand: commands.assignInquiry },
  saveNote: { saveNoteCommand: commands.saveNote },
  linkContact: { linkContactCommand: commands.linkContact },
  createContact: { createContactCommand: commands.createContact },
  updateSettings: { updateSettingsCommand: commands.updateSettings },
  submitInquiry: { submitInquiryCommand: commands.submitInquiry },
};

const router = { push: navigate, replace: navigate, refresh };

export const routing = {
  useRouter: () => router,
  usePathname: () => "/inquiries/forms",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export function resetInquiriesUi(): void {
  page.refresh = () => undefined;
  address.params = new URLSearchParams();
  navigate.mockReset();
  refresh.mockClear();
  toast.success.mockReset();
  toast.error.mockReset();
  for (const command of Object.values(commands)) {
    command.mockReset().mockResolvedValue({ success: true });
  }
  commands.createForm.mockResolvedValue({
    success: true,
    data: { id: NEW_FORM_ID },
  });
}

export function prepareBrowser(): void {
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

export function inInquiriesApp(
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
        <TimezoneProvider timezone="America/New_York">
          {content}
        </TimezoneProvider>
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

export function open(content: ReactNode, options: AppOptions = {}): User {
  render(inInquiriesApp(content, options));
  return userEvent.setup();
}

export function openWithRefresh(
  content: () => ReactNode,
  options: AppOptions = {},
): User {
  const shown = () => inInquiriesApp(content(), options);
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

export function button(name: string | RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

export function combobox(name: string | RegExp): HTMLElement {
  return screen.getByRole("combobox", { name });
}

export function formOf(element: HTMLElement): HTMLFormElement {
  const form = element.closest("form");
  if (form === null) {
    throw new Error("The element is not in a form");
  }
  return form;
}

export async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

export async function pasteInto(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.click(field);
  await user.paste(text);
}

export async function choose(
  user: User,
  field: string | RegExp,
  option: string | RegExp,
) {
  await user.click(combobox(field));
  await user.click(await screen.findByRole("option", { name: option }));
  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
}

export async function chooseIn(
  user: User,
  field: HTMLElement,
  option: string,
): Promise<void> {
  await user.clear(field);
  await user.type(field, option);
  await user.click(await screen.findByRole("option", { name: option }));
  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
}

export function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}
