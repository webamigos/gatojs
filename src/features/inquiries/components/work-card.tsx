import { useTranslations } from "next-intl";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { NoteForm } from "./note-form";
import { OwnerField } from "./owner-field";
import { SectionCard } from "./section-card";

interface WorkCardProps {
  inquiry: Pick<InquiryDetails, "id" | "owner" | "note">;
  members: readonly SelectOption[] | null;
}

export function WorkCard({ inquiry, members }: WorkCardProps): never {
  throw new Error("not implemented");
}
