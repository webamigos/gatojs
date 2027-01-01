import { act, screen } from "@testing-library/react";
import { CheckPriceCard } from "../check-price-card";
import {
  button,
  choose,
  retype,
  textbox,
  type Locale,
  type User,
} from "./catalog-ui-fixture";
import { askPrice, open, SPRING_ID } from "./price-ui-fixture";

export const PRICED = {
  status: "priced",
  unitPrice: "18.5",
  priceListId: SPRING_ID,
  priceListName: "Spring",
};

export function openCard({
  defaultCurrency = "EUR",
  locale,
}: { defaultCurrency?: string | null; locale?: Locale } = {}): User {
  return open(
    <CheckPriceCard today="2027-03-15" defaultCurrency={defaultCurrency} />,
    { locale },
  );
}

export async function checkDesk(): Promise<User> {
  const user = openCard();
  await choose(user, /^Product/, "desk", /^DESK-S/);
  await user.click(button("Check"));
  return user;
}

export function answerPriceLater(): (answer: Response) => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<Response>();
  askPrice.mockReturnValueOnce(promise);
  return (answer) => act(async () => resolve(answer));
}

export function shownAnswer(): string | null {
  return screen.getByRole("status").textContent;
}

export const CHANGES: [string, (user: User) => Promise<void>][] = [
  ["the product", (user) => choose(user, /^Product/, "red", /^RED/)],
  ["the customer", (user) => choose(user, "Customer", "ini", "Initech")],
  ["the currency", (user) => choose(user, /^Currency/, "USD", /^USD/)],
  [
    "the quantity",
    async (user) => {
      await retype(user, textbox(/^Quantity/), "2");
      await user.tab();
    },
  ],
  [
    "the day",
    async (user) => {
      await retype(user, textbox(/^Day/), "3/16/2027");
      await user.tab();
    },
  ],
];
