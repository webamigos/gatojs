import type { ComponentProps, ReactNode } from "react";
import { act, screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { OperationResult } from "@/shared/types/common";
import { TestIntlProvider } from "@/test/intl";
import type { ProductDetails } from "../../contracts/catalog.types";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

export type Locale = "en" | "pl";
export type User = ReturnType<typeof userEvent.setup>;

type Command<T> = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<T>>;

export const MESSAGES = {
  en: { ...coreEnglish, catalog: english },
  pl: { ...corePolish, catalog: polish },
};

export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";
export const PRODUCT_ID = "0190a000-0000-7000-8000-000000000001";
export const OTHER_PRODUCT_ID = "0190a000-0000-7000-8000-000000000002";
export const PIECE_ID = "0190a000-0000-7000-8000-0000000000b1";
export const HOUR_ID = "0190a000-0000-7000-8000-0000000000b2";
export const FULL_RATE_ID = "0190a000-0000-7000-8000-0000000000d1";
export const LOW_RATE_ID = "0190a000-0000-7000-8000-0000000000d2";
export const OLD_RATE_ID = "0190a000-0000-7000-8000-0000000000d3";
export const SMALL_ID = "0190a000-0000-7000-8000-0000000000e1";
export const LARGE_ID = "0190a000-0000-7000-8000-0000000000e2";
export const FORMER_ID = "0190a000-0000-7000-8000-0000000000e3";

export const OLD_VERSION = "2027-03-01T10:00:00.123Z";
export const NEW_VERSION = "2027-03-01T10:05:00.000Z";

export const UNITS = [
  { value: HOUR_ID, label: "h" },
  { value: PIECE_ID, label: "pcs" },
];

export const RATES = [
  { value: FULL_RATE_ID, label: "Full" },
  { value: LOW_RATE_ID, label: "Reduced" },
];

export const DESK: ProductDetails = {
  id: PRODUCT_ID,
  version: OLD_VERSION,
  name: "Oak desk",
  description: "Solid oak\nTwo drawers",
  unit: { id: PIECE_ID, name: "pcs" },
  taxRate: { id: FULL_RATE_ID, name: "Full" },
  variants: [{ id: SMALL_ID, code: "DESK", name: null, isArchived: false }],
  archivedAt: null,
};

export const DESK_IN_SIZES: ProductDetails = {
  ...DESK,
  variants: [
    { id: SMALL_ID, code: "DESK-S", name: "Small", isArchived: false },
    { id: LARGE_ID, code: "DESK-L", name: "Large", isArchived: false },
    { id: FORMER_ID, code: "DESK-XL", name: "Huge", isArchived: true },
  ],
};

export const CHANGED_TEXT =
  "Somebody saved this record first. Your changes are not saved.";
export const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: CHANGED_TEXT,
};

export const navigate = vi.fn<(href: string) => void>();
export const page = { refresh: () => undefined as void };
export const refresh = vi.fn(() => page.refresh());
export const toast = { success: vi.fn(), error: vi.fn() };

export const commands = {
  createProduct: vi.fn<Command<{ id: string }>>(),
  updateProduct: vi.fn<Command<void>>(),
  archiveProduct: vi.fn<Command<{ recordId: string }>>(),
  restoreProduct: vi.fn<Command<{ recordId: string }>>(),
  archiveVariant: vi.fn<Command<{ recordId: string }>>(),
  restoreVariant: vi.fn<Command<{ recordId: string }>>(),
  saveUnit: vi.fn<Command<{ id: string }>>(),
  deleteUnit: vi.fn<Command<void>>(),
  saveTaxRate: vi.fn<Command<{ id: string }>>(),
  archiveTaxRate: vi.fn<Command<{ recordId: string }>>(),
  updateSettings: vi.fn<Command<void>>(),
  setCosts: vi.fn<Command<void>>(),
};

export const commandFiles = {
  createProduct: { createProductCommand: commands.createProduct },
  updateProduct: { updateProductCommand: commands.updateProduct },
  archiveProduct: { archiveProductCommand: commands.archiveProduct },
  restoreProduct: { restoreProductCommand: commands.restoreProduct },
  archiveVariant: { archiveVariantCommand: commands.archiveVariant },
  restoreVariant: { restoreVariantCommand: commands.restoreVariant },
  saveUnit: { saveUnitCommand: commands.saveUnit },
  deleteUnit: { deleteUnitCommand: commands.deleteUnit },
  saveTaxRate: { saveTaxRateCommand: commands.saveTaxRate },
  archiveTaxRate: { archiveTaxRateCommand: commands.archiveTaxRate },
  updateSettings: { updateSettingsCommand: commands.updateSettings },
  setCosts: { setCostsCommand: commands.setCosts },
};

export const routing = {
  useRouter: () => ({ push: navigate, replace: navigate, refresh }),
  usePathname: () => "/catalog/products",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export function resetCatalogUi(): void {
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

export function inCatalogApp(
  content: ReactNode,
  {
    locale = "en",
    serviceMode = false,
  }: { locale?: Locale; serviceMode?: boolean } = {},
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

export function textboxes(name: string | RegExp): HTMLElement[] {
  return screen.queryAllByRole("textbox", { name });
}

export function textAt(name: string | RegExp, index: number): HTMLElement {
  const field = textboxes(name)[index];
  if (field === undefined) {
    throw new Error(`There is no field ${name} in row ${index + 1}`);
  }
  return field;
}

export function combobox(name: string | RegExp): HTMLElement {
  return screen.getByRole("combobox", { name });
}

export function button(name: string | RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

export async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

export async function choose(
  user: User,
  field: string | RegExp,
  typed: string,
  option: string | RegExp = typed,
) {
  await user.clear(combobox(field));
  await user.type(combobox(field), typed);
  await user.click(await screen.findByRole("option", { name: option }));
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
