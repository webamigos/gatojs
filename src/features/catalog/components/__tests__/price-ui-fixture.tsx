import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { OperationResult } from "@/shared/types/common";
import type {
  PriceListDetails,
  PriceListRow,
  VariantPrices,
} from "../../contracts/price.types";
import {
  inCatalogApp,
  LARGE_ID,
  OLD_VERSION,
  resetCatalogUi,
  SMALL_ID,
  type Locale,
  type User,
} from "./catalog-ui-fixture";

type Command<T> = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<T>>;

export const STANDARD_ID = "0190a000-0000-7000-8000-000000000101";
export const SPRING_ID = "0190a000-0000-7000-8000-000000000102";
export const SUMMER_ID = "0190a000-0000-7000-8000-000000000103";
export const DRAFT_ID = "0190a000-0000-7000-8000-000000000104";
export const WHOLESALE_ID = "0190a000-0000-7000-8000-000000000201";
export const PARTNERS_ID = "0190a000-0000-7000-8000-000000000202";
export const PAINT_ID = "0190a000-0000-7000-8000-0000000000e9";
export const COMPANY_ID = "0190a000-0000-7000-8000-000000000301";

export const GROUPS = [
  { value: PARTNERS_ID, label: "Partners" },
  { value: WHOLESALE_ID, label: "Wholesale" },
];

export const STANDARD_ROW: PriceListRow = {
  id: STANDARD_ID,
  name: "Standard",
  currency: "PLN",
  forEveryone: true,
  groupNames: [],
  validFrom: null,
  validTo: null,
  state: "valid",
};

export const STANDARD: PriceListDetails = {
  id: STANDARD_ID,
  version: OLD_VERSION,
  name: "Standard",
  currency: "PLN",
  forEveryone: true,
  groups: [],
  validFrom: null,
  validTo: null,
  hasPrices: false,
  archivedAt: null,
  sameStart: [],
};

const DESK_PRICES: Omit<VariantPrices, "variantId" | "code" | "name"> = {
  unitName: "pcs",
  quantityDigits: 0,
  steps: [],
};

export const SMALL_DESK: VariantPrices = {
  ...DESK_PRICES,
  variantId: SMALL_ID,
  code: "DESK-S",
  name: "Oak desk, Small",
  steps: [
    { minQuantity: "0", unitPrice: "20" },
    { minQuantity: "100", unitPrice: "13.5" },
  ],
};

export const LARGE_DESK: VariantPrices = {
  ...DESK_PRICES,
  variantId: LARGE_ID,
  code: "DESK-L",
  name: "Oak desk, Large",
};

export const PAINT: VariantPrices = {
  variantId: PAINT_ID,
  code: "RED",
  name: "Paint",
  unitName: "l",
  quantityDigits: 2,
  steps: [{ minQuantity: "0", unitPrice: "1.05" }],
};

export function pageOf<T>(items: T[], totalItems = items.length) {
  return {
    items,
    totalItems,
    totalPages: Math.ceil(totalItems / 50),
    currentPage: 1,
    pageSize: 50,
  };
}

export const priceCommands = {
  savePriceList: vi.fn<Command<{ id: string }>>(),
  archivePriceList: vi.fn<Command<{ recordId: string }>>(),
  restorePriceList: vi.fn<Command<{ recordId: string }>>(),
  setPrices: vi.fn<Command<void>>(),
};

export const priceCommandFiles = {
  savePriceList: { savePriceListCommand: priceCommands.savePriceList },
  archivePriceList: { archivePriceListCommand: priceCommands.archivePriceList },
  restorePriceList: { restorePriceListCommand: priceCommands.restorePriceList },
  setPrices: { setPricesCommand: priceCommands.setPrices },
};

export const askPrice =
  vi.fn<(url: URL, init: RequestInit | undefined) => Promise<Response>>();

const OPTIONS: Record<string, { value: string; label: string }[]> = {
  "/api/catalog/variants/options": [
    { value: SMALL_ID, label: "DESK-S · Oak desk, Small" },
    { value: PAINT_ID, label: "RED · Paint" },
  ],
  "/api/contacts/companies/options": [{ value: COMPANY_ID, label: "Initech" }],
};

async function answerRequest(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(String(input), "https://app.example");
  if ((init?.method ?? "GET") !== "GET") {
    throw new Error(`Only GET is expected, not ${init?.method}`);
  }
  if (url.pathname === "/api/catalog/price") {
    return askPrice(url, init);
  }
  const options = OPTIONS[url.pathname];
  if (options === undefined) {
    throw new Error(`Nothing answers ${url.pathname}`);
  }
  return Response.json({ options, hasMore: false });
}

export function resetPriceUi(): void {
  resetCatalogUi();
  for (const command of Object.values(priceCommands)) {
    command.mockReset().mockResolvedValue({ success: true });
  }
  askPrice.mockReset();
  vi.stubGlobal("fetch", answerRequest);
}

export function askedPrices(): Record<string, string>[] {
  return askPrice.mock.calls.map(([url]) =>
    Object.fromEntries(url.searchParams),
  );
}

export function open(
  content: ReactNode,
  options: { locale?: Locale; serviceMode?: boolean } = {},
): User {
  render(inCatalogApp(content, options));
  return userEvent.setup();
}

export function product(name: RegExp) {
  return within(screen.getByRole("group", { name }));
}

export function quantityOf(name: RegExp, row = 0): HTMLElement {
  return product(name).getAllByRole("textbox", { name: "From quantity" })[row];
}

export function priceOf(name: RegExp, row = 0): HTMLElement {
  return product(name).getAllByRole("textbox", { name: "Net price" })[row];
}

export function sentPrices(): unknown[] {
  return priceCommands.setPrices.mock.calls.map(([input]) => input);
}
