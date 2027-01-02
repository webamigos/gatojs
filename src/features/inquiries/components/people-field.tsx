"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { LabelledField } from "./labelled-field";

interface PeopleFieldProps {
  members: readonly SelectOption[];
  value: readonly string[];
  isLocked: boolean;
  onChange: (ids: string[]) => void;
}

export function PeopleField({
  members,
  value,
  isLocked,
  onChange,
}: PeopleFieldProps): never {
  throw new Error("not implemented");
}
