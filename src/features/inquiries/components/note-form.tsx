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

function OpenedNoteForm({ inquiryId, note }: NoteFormProps) {
  const t = useTranslations("inquiries");
  const tc = useTranslations("common");
  const router = useRouter();
  const { send, code, isBusy, dialog } = useInquiriesAction();
  const [text, setText] = useState(note ?? "");
  const [isWrong, setIsWrong] = useState(false);

  function save() {
    const input = { id: inquiryId, note: text, noteBefore: note };
    const { success } = saveNoteSchema.safeParse(input);
    setIsWrong(!success);
    if (success) {
      void send(saveNoteCommand, input, () => {
        toast.success(t("note-saved"));
        router.refresh();
      });
    }
  }

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBusy) {
          save();
        }
      }}
    >
      <LabelledField
        label={t("field-note")}
        hint={t("note-hint")}
        problem={isWrong ? t("invalid-note") : undefined}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={4}
            value={text}
            onChange={({ target }) => setText(target.value)}
            readOnly={isBusy}
          />
        )}
      </LabelledField>
      <RecordChangedNotice code={code} onReload={() => router.refresh()} />
      <BusyButton type="submit" variant="outline" busy={isBusy}>
        {tc("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}

// WHY: a note of somebody else starts the form again, and any other refresh keeps what is typed.
export function NoteForm(props: NoteFormProps) {
  return <OpenedNoteForm key={props.note} {...props} />;
}
