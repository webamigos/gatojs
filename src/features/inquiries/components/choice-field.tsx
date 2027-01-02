import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LabelledField } from "./labelled-field";

interface ChoiceFieldProps<T extends string> {
  label: string;
  hint?: string;
  value: T;
  choices: readonly T[];
  nameOf: (choice: T) => string;
  isLocked: boolean;
  onChange: (choice: T) => void;
}

export function ChoiceField<T extends string>({
  label,
  hint,
  value,
  choices,
  nameOf,
  isLocked,
  onChange,
}: ChoiceFieldProps<T>): never {
  throw new Error("not implemented");
}
