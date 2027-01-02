import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ENTRY_KINDS, entryKindSchema } from "../contracts/entry.schemas";
import type { EntryKind } from "../contracts/entry.types";
import { LabelledField } from "./labelled-field";

interface EntryKindFieldProps {
  kind: EntryKind;
  isLocked: boolean;
  onChange: (kind: EntryKind) => void;
}

export function EntryKindField({
  kind: chosen,
  isLocked,
  onChange,
}: EntryKindFieldProps) {
  const t = useTranslations("contacts");
  return (
    <LabelledField label={t("field-entry-kind")} required>
      {(control) => (
        <Select
          value={chosen}
          onValueChange={(kind) => onChange(entryKindSchema.parse(kind))}
          readOnly={isLocked}
        >
          <SelectTrigger {...control} className="w-full">
            <SelectValue>{t(`entry-${chosen}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {ENTRY_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {t(`entry-${kind}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </LabelledField>
  );
}
