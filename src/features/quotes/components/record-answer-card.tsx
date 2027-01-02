"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { DayField } from "@/shared/components/fields/day-field";
import { recordAnswerSchema } from "../contracts/answer.schemas";
import type { AnswerKind } from "../contracts/answer.types";
import { recordAnswerCommand } from "../services/commands/record-answer-command";
import { AnswerChoice, CommentField, NameFields } from "./answer-fields";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useQuotesAction } from "./use-quotes-action";

interface RecordAnswerCardProps {
  versionId: string;
  today: string;
}

export function RecordAnswerCard({ versionId, today }: RecordAnswerCardProps) {
  const t = useTranslations("quotes");
  const router = useRouter();
  const { send, code, isBusy, dialog } = useQuotesAction();
  const [answer, setAnswer] = useState<AnswerKind | null>(null);
  const [day, setDay] = useState(today);
  const [typed, setTyped] = useState({
    firstName: "",
    lastName: "",
    comment: "",
  });
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());
  const fields = {
    values: typed,
    onChange: (changed: Partial<typeof typed>) =>
      setTyped((before) => ({ ...before, ...changed })),
    wrong,
    isBusy,
  };
  // WHY: the form checks everything except the day of sending, which only the server compares.
  const isDayWrong = wrong.has("day") || code === "core.invalid-input";

  function save(kind: AnswerKind) {
    const person =
      kind === "accepted"
        ? typed
        : { ...typed, firstName: null, lastName: null };
    const input = { versionId, answer: kind, day, ...person };
    const { error } = recordAnswerSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path.join("."))));
    if (error === undefined) {
      void send(recordAnswerCommand, input, () => {
        toast.success(t("answer-recorded"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard title={t("record-answer")}>
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (answer !== null && !isBusy) {
            save(answer);
          }
        }}
      >
        <p className="text-sm text-muted-foreground">
          {t("record-answer-hint")}
        </p>
        <AnswerChoice
          legend={t("record-answer-kind")}
          labels={{
            accepted: t("record-accepted"),
            rejected: t("record-rejected"),
          }}
          value={answer}
          onChange={setAnswer}
          isBusy={isBusy}
        />
        {answer !== null && (
          <>
            {answer === "accepted" && <NameFields {...fields} />}
            <LabelledField
              label={t("answer-day")}
              required
              problem={isDayWrong ? t("invalid-answer-day") : undefined}
              className="max-w-xs"
            >
              {(attributes) => (
                <DayField
                  {...attributes}
                  value={day}
                  onChange={setDay}
                  max={today}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
            <CommentField {...fields} />
            <BusyButton type="submit" busy={isBusy}>
              {t("record-save")}
            </BusyButton>
          </>
        )}
      </form>
      {dialog}
    </SectionCard>
  );
}
