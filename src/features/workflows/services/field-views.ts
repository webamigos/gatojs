import type { TransitionFieldView } from "../contracts/status-view.types";
import { transitionFields, type ShownInput } from "./transition-fields";

export function fieldViews(
  input: ShownInput,
  label: (labelKey: string) => string,
): TransitionFieldView[] {
  return transitionFields(input).map(({ labelKey, options, ...field }) => ({
    ...field,
    label: label(labelKey),
    ...(options !== undefined && {
      options: options.map((option) => ({
        value: option.value,
        label: label(option.labelKey),
      })),
    }),
  }));
}
