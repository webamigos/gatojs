"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { answerQuoteSchema } from "../contracts/answer.schemas";
import type { AnswerKind } from "../contracts/answer.types";
import { answerQuote } from "../services/commands/answer-quote";
import { AnswerChoice, CommentField, NameFields } from "./answer-fields";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";

// WHY: after these the same answer can work in a moment, so the page stays with what was typed.
// Any other refusal means that the quote has another state, and the page shows it.
const WORTH_REPEATING: ReadonlySet<string | undefined> = new Set([
  "quotes.answer-not-saved",
  "quotes.too-many-attempts",
  "core.invalid-input",
]);

const NOTHING_TYPED = {
  firstName: "",
  lastName: "",
  email: "",
  comment: "",
  consent: false,
};

interface AnswerFormProps {
  token: string;
  consentText: string;
}

export function AnswerForm({ token, consentText }: AnswerFormProps) {
  const t = useTranslations("quotes");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const consentId = useId();
  const [answer, setAnswer] = useState<AnswerKind | null>(null);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);

  const labels = {
    accepted: t("answer-accept"),
    rejected: t("answer-reject"),
  };
  const fields = {
    values: typed,
    onChange: (changed: Partial<typeof typed>) =>
      setTyped((before) => ({ ...before, ...changed })),
    wrong,
    isBusy,
  };

  async function save(kind: AnswerKind) {
    const { comment, ...person } = typed;
    const input = {
      token,
      locale,
      answer: kind,
      ...(kind === "accepted" ? person : { comment }),
    };
    const { error } = answerQuoteSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path.join("."))));
    setProblem(undefined);
    if (error !== undefined) {
      return;
    }
    setIsBusy(true);
    try {
      const result = await answerQuote(input);
      if (result.success) {
        router.refresh();
        return;
      }
      setProblem(result.error);
      setIsBusy(false);
      if (!WORTH_REPEATING.has(result.code)) {
        router.refresh();
      }
    } catch {
      setProblem(te("connection"));
      setIsBusy(false);
    }
  }

  return (
    <SectionCard title={t("section-answer")}>
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (answer !== null && !isBusy) {
            void save(answer);
          }
        }}
      >
        <p className="text-sm text-muted-foreground">{t("answer-anyone")}</p>
        <AnswerChoice
          legend={t("section-answer")}
          labels={labels}
          value={answer}
          onChange={setAnswer}
          isBusy={isBusy}
        />
        {answer === "accepted" && (
          <>
            <NameFields {...fields} />
            <LabelledField
              label={t("field-email")}
              required
              problem={
                wrong.has("email") ? t("invalid-answer-email") : undefined
              }
            >
              {(attributes) => (
                <Input
                  {...attributes}
                  type="email"
                  autoComplete="email"
                  value={typed.email}
                  onChange={({ target }) =>
                    fields.onChange({ email: target.value })
                  }
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
            <div className="space-y-2">
              <div className="flex items-start gap-3">
                <Checkbox
                  id={consentId}
                  className="mt-0.5"
                  checked={typed.consent}
                  onCheckedChange={(consent) => fields.onChange({ consent })}
                  readOnly={isBusy}
                  aria-required
                  aria-invalid={wrong.has("consent")}
                  aria-describedby={
                    wrong.has("consent") ? `${consentId}-problem` : undefined
                  }
                />
                <Label
                  htmlFor={consentId}
                  className="block leading-normal wrap-anywhere whitespace-pre-line"
                >
                  {consentText}
                </Label>
              </div>
              {wrong.has("consent") && (
                <FormError id={`${consentId}-problem`}>
                  {t("invalid-answer-consent")}
                </FormError>
              )}
            </div>
          </>
        )}
        {answer === "rejected" && (
          <CommentField {...fields} hint={t("answer-comment-hint")} />
        )}
        {problem !== undefined && (
          <InlineAlert variant="destructive" title={problem} />
        )}
        {answer !== null && (
          <BusyButton
            type="submit"
            variant={answer === "accepted" ? "default" : "destructive"}
            busy={isBusy}
          >
            {labels[answer]}
          </BusyButton>
        )}
      </form>
    </SectionCard>
  );
}
