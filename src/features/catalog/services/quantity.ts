import { quantitySchema } from "../contracts/price.schemas";
import { refusal } from "./catalog-client";

export function assertQuantity(quantity: string, digits: number): void {
  const [, fraction = ""] = quantity.split(".");
  if (
    !quantitySchema.safeParse(quantity).success ||
    fraction.replace(/0+$/, "").length > digits
  ) {
    throw refusal("catalog.invalid-quantity");
  }
}
