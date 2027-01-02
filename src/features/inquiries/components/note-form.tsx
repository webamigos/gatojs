"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { saveNoteSchema } from "../contracts/inquiry.schemas";
import { saveNoteCommand } from "../services/commands/save-note-command";
import { LabelledField } from "./labelled-field";
import { useInquiriesAction } from "./use-inquiries-action";

interface NoteFormProps {
  inquiryId: string;
  note: string | null;
}

export function NoteForm({ inquiryId, note }: NoteFormProps): never {
  throw new Error("not implemented");
}
