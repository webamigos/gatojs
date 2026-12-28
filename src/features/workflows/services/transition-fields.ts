export interface TransitionField {
  readonly name: string;
  readonly labelKey: string;
  readonly kind:
    "text" | "multiline" | "number" | "date" | "choice" | "checkbox";
  readonly required: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly min?: number;
  readonly max?: number;
  readonly options?: readonly {
    readonly value: string;
    readonly labelKey: string;
  }[];
}
