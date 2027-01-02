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
}: ChoiceFieldProps<T>) {
  return (
    <LabelledField label={label} hint={hint}>
      {(control) => (
        <Select
          value={value}
          onValueChange={(chosen) => chosen !== null && onChange(chosen)}
          readOnly={isLocked}
        >
          <SelectTrigger {...control} className="w-full">
            <SelectValue>{nameOf(value)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice}>
                {nameOf(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </LabelledField>
  );
}
