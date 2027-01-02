import { useId, type ReactNode } from "react";
import {
  FormError,
  FormField,
  FormHint,
  FormLabel,
} from "@/components/ui/form";

export interface ControlProps {
  id: string;
  "aria-required": boolean;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
}

interface LabelledFieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  problem?: string;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}

export function LabelledField({
  label,
  required = false,
  hint,
  problem,
  className,
  children,
}: LabelledFieldProps) {
  const id = useId();
  const noteId = useId();
  const note = problem ?? hint;
  return (
    <FormField className={className}>
      <FormLabel htmlFor={id} required={required}>
        {label}
      </FormLabel>
      {children({
        id,
        "aria-required": required,
        "aria-invalid": problem !== undefined,
        "aria-describedby": note && noteId,
      })}
      {problem === undefined ? (
        hint && <FormHint id={noteId}>{hint}</FormHint>
      ) : (
        <FormError id={noteId}>{problem}</FormError>
      )}
    </FormField>
  );
}
