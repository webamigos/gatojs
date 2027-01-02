import { act, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";
import { z } from "zod";
import type {
  FormChoices,
  QuoteDetails,
  QuoteItemView,
} from "../../contracts/quote.types";
import { QuoteForm } from "../quote-form";
import {
  CABLE,
  CABLE_ID,
  CHOICES,
  DRAFT,
  FULL_RATE_ID,
  LAMP,
  LAMP_ID,
  PAINT,
  PAINT_ID,
} from "./quote-data";
import {
  ANNA_ID,
  button,
  chooseIn,
  combobox,
  commands,
  CONTOSO_ID,
  EWA_ID,
  fieldOf,
  NEW_QUOTE_ID,
  NORTHWIND_ID,
  open,
  openWithRefresh,
  OWNERS,
  productOf,
  region,
  resetQuotesUi,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

const FACTS = {
  [CABLE_ID]: {
    code: "CAB-1",
    name: "Copper cable",
    unitName: "m",
    quantityDigits: 2,
    taxRateName: "Full",
    listPrice: "100",
    priceListName: "Standard",
    unitPrice: "100",
    net: "180",
  },
  [LAMP_ID]: {
    code: "LAMP",
    name: "Desk lamp",
    unitName: "pcs",
    quantityDigits: 0,
    taxRateName: "Full",
    listPrice: null,
    priceListName: null,
    unitPrice: null,
    net: null,
  },
  [PAINT_ID]: null,
};

export const TOTALS = {
  net: "180",
  tax: "41.4",
  gross: "221.4",
  rates: [
    { taxRateId: FULL_RATE_ID, taxRateName: "Full", net: "180", tax: "41.4" },
  ],
};

export function totalsOf(gross: string) {
  return { ...TOTALS, gross };
}

const questionSchema = z.strictObject({
  companyId: z.string().nullable(),
  currency: z.string(),
  items: z.array(
    z.looseObject({
      variantId: z.enum([CABLE_ID, LAMP_ID, PAINT_ID]).nullable(),
      quantity: z.string(),
      discountPercent: z.string(),
      unitPrice: z.string().optional(),
      name: z.string().optional(),
    }),
  ),
});

export type Question = z.infer<typeof questionSchema>;

export const askPreview =
  vi.fn<(question: Question, signal: AbortSignal) => Promise<Response>>();

export function refusal(error: string, status = 422): Response {
  return Response.json({ error }, { status });
}

// WHY: like the server, it refuses a typed price for a product that has a price on a list.
export async function answerLikeServer({ items }: Question): Promise<Response> {
  const answers = items.map(({ variantId, unitPrice = null, name }) => {
    if (variantId === null) {
      return {
        ...FACTS[LAMP_ID],
        name,
        taxRateName: "Reduced",
        unitPrice,
        net: "20",
      };
    }
    const facts = FACTS[variantId];
    return facts === null || facts.listPrice !== null
      ? facts
      : { ...facts, unitPrice, net: unitPrice === null ? null : "50" };
  });
  const isPriceRefused = items.some(
    ({ variantId, unitPrice }) =>
      variantId === CABLE_ID && unitPrice !== undefined,
  );
  const isCounted = answers.every((answer) => answer !== null && answer.net);
  return isPriceRefused
    ? refusal("core.invalid-input")
    : Response.json({ items: answers, totals: isCounted ? TOTALS : null });
}

const OPTIONS: Record<string, { value: string; label: string }[]> = {
  "/api/catalog/variants/options": [
    { value: CABLE_ID, label: CABLE },
    { value: LAMP_ID, label: LAMP },
    { value: PAINT_ID, label: PAINT },
  ],
  "/api/contacts/companies/options": [
    { value: NORTHWIND_ID, label: "Northwind Traders" },
    { value: CONTOSO_ID, label: "Contoso" },
  ],
  "/api/contacts/people/options": [
    { value: ANNA_ID, label: "Anna Kowalska" },
    { value: EWA_ID, label: "Ewa Adamska" },
  ],
};

export const askedOptions: URL[] = [];

async function answerRequest(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(String(input), "https://app.example");
  if (url.pathname === "/api/quotes/preview") {
    return askPreview(
      questionSchema.parse(JSON.parse(String(init?.body))),
      init?.signal ?? new AbortController().signal,
    );
  }
  const options = OPTIONS[url.pathname];
  if (options === undefined) {
    throw new Error(`Nothing answers ${url.pathname}`);
  }
  askedOptions.push(url);
  return Response.json({ options, hasMore: false });
}

export function resetQuoteForm(): void {
  resetQuotesUi();
  commands.createQuote.mockResolvedValue({
    success: true,
    data: { id: NEW_QUOTE_ID },
  });
  askedOptions.length = 0;
  askPreview.mockReset().mockImplementation(answerLikeServer);
  vi.stubGlobal("fetch", answerRequest);
}

export function openNewForm({
  choices,
  ...options
}: AppOptions & { choices?: Partial<FormChoices> } = {}): User {
  return open(
    <QuoteForm choices={{ ...CHOICES, ...choices }} owners={OWNERS} />,
    options,
  );
}

export const database: { current: QuoteDetails } = { current: DRAFT };

export function openSavedForm(
  quote: QuoteDetails = DRAFT,
  options: AppOptions = {},
): User {
  database.current = quote;
  return openWithRefresh(
    () => (
      <QuoteForm quote={database.current} choices={CHOICES} owners={OWNERS} />
    ),
    options,
  );
}

export function withItems(...items: QuoteItemView[]): QuoteDetails {
  return { ...DRAFT, current: { ...DRAFT.current, items } };
}

export function questions(): Question[] {
  return askPreview.mock.calls.map(([question]) => question);
}

export function answerPreviewLater(): (answer: Response) => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<Response>();
  askPreview.mockReturnValueOnce(promise);
  return (answer) => act(async () => resolve(answer));
}

export function totals(): HTMLElement {
  return region("Totals");
}

export async function findTotal(gross: string): Promise<void> {
  await waitFor(() => expect(totals()).toHaveTextContent(gross));
}

export function chooseProduct(user: User, number: number, label: string) {
  return chooseIn(user, productOf(number), label.slice(0, 3), label);
}

export async function fillNewQuote(user: User): Promise<void> {
  await chooseIn(user, combobox(/^Company/), "north", "Northwind Traders");
  await chooseProduct(user, 1, CABLE);
}

export async function fillTypedItem(user: User, number: number): Promise<void> {
  await user.type(fieldOf(number, /^Name/), "Delivery");
  await user.type(fieldOf(number, /^Unit/), "pcs");
  await user.type(fieldOf(number, /^Net price/), "20");
  await user.tab();
}

export function saveDraft(user: User): Promise<void> {
  return user.click(button("Save the draft"));
}

export function sentQuote(call = 0): unknown {
  return commands.createQuote.mock.calls[call]?.[0];
}

export function sentDraft(call = 0): unknown {
  return commands.updateDraft.mock.calls[call]?.[0];
}
