import {
  MAX_COUNTER_VALUE,
  renderNumber,
  type NumberFormat,
} from "./number-format";
import { refusal } from "./refusal";

export function renderNextNumber(
  numbering: NumberFormat,
  next: { value: number; day: string },
): string {
  if (next.value > MAX_COUNTER_VALUE) {
    throw refusal("numbering.numbers-used-up");
  }
  return renderNumber(numbering, next);
}
