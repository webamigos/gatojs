import type { SelectOption } from "./select-option";

export function chosenOption(
  value: string | null,
  options: readonly SelectOption[],
  selected?: SelectOption | null,
): SelectOption | null {
  if (value === null) {
    return null;
  }
  const listed = options.find((option) => option.value === value);
  if (listed) {
    return listed;
  }
  return selected?.value === value ? selected : { value, label: value };
}
