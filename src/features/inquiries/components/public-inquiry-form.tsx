"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import type { PublicForm } from "../contracts/form.types";
import {
  fieldUse,
  OPTIONAL_FIELDS,
  submitInquirySchema,
  wrongAnswers,
} from "../contracts/inquiry.schemas";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { LabelledField } from "./labelled-field";

const NOTHING_TYPED = {
  email: "",
  name: "",
  phone: "",
  company: "",
  message: "",
  trap: "",
};

const AUTOCOMPLETE = {
  name: "name",
  phone: "tel",
  company: "organization",
} as const;

const PROBLEMS = {
  "core.record-changed": "form-changed",
  "core.invalid-input": "form-invalid",
  "inquiries.too-many": "errors.too-many",
  "inquiries.form-closed": "errors.form-closed",
} as const;

type Problem = (typeof PROBLEMS)[keyof typeof PROBLEMS] | "errors.save-failed";

function problemOf(code: string | undefined): Problem {
  return PROBLEMS[code as keyof typeof PROBLEMS] ?? "errors.save-failed";
}

function SentNote() {
  const t = useTranslations("inquiries");
  const noteRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => noteRef.current?.focus(), []);
  return (
    <h1
      ref={noteRef}
      tabIndex={-1}
      className="text-lg font-medium text-balance outline-none"
    >
      {t("form-sent")}
    </h1>
  );
}

interface PublicInquiryFormProps {
  address: string;
  form: PublicForm;
}

export function PublicInquiryForm({ address, form }: PublicInquiryFormProps) {
  const t = useTranslations("inquiries");
  const router = useRouter();
  const consentId = useId();
  // WHY: a changed form is loaded again under the same typed data, and the time of filling must
  // count from the first opening.
  const [openedAt] = useState(form.openedAt);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [acceptedText, setAcceptedText] = useState<string | null>(null);
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<Problem>();
  const [isBusy, setIsBusy] = useState(false);
  const [isSent, setIsSent] = useState(false);

  const { consentText } = form;
  const hasConsent = consentText !== null && acceptedText === consentText;
  const asked = OPTIONAL_FIELDS.filter(
    (field) => fieldUse(form, field) !== "off",
  );

  function type(changed: Partial<typeof typed>) {
    setTyped((before) => ({ ...before, ...changed }));
  }

  async function send() {
    const answers = Object.fromEntries(
      OPTIONAL_FIELDS.map((field) => [
        field,
        asked.includes(field) ? typed[field] : null,
      ]),
    ) as Record<(typeof OPTIONAL_FIELDS)[number], string | null>;
    const input = {
      ...typed,
      ...answers,
      version: form.version,
      openedAt,
      hasConsent,
    };
    const { error } = submitInquirySchema.safeParse(input);
    const empty = wrongAnswers(form, {
      hasConsent,
      name: answers.name?.trim() || null,
      phone: answers.phone?.trim() || null,
      company: answers.company?.trim() || null,
    });
    const found = new Set([
      ...(error?.issues.map(({ path }) => path.join(".")) ?? []),
      ...empty,
    ]);
    setWrong(found);
    setProblem(undefined);
    if (found.size > 0) {
      return;
    }
    setIsBusy(true);
    try {
      const { success, code } = await submitInquiryCommand(address, input);
      setIsSent(success);
      if (!success) {
        setProblem(problemOf(code));
        if (code === "core.record-changed") {
          router.refresh();
        }
      }
    } catch {
      setProblem("errors.save-failed");
    } finally {
      setIsBusy(false);
    }
  }

  if (isSent) {
    return <SentNote />;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="wrap-anywhere text-muted-foreground">
          {form.organizationName}
        </p>
        <h1 className="text-2xl font-semibold text-balance wrap-anywhere">
          {form.title}
        </h1>
        {form.introduction !== null && (
          <p className="wrap-anywhere whitespace-pre-line">
            {form.introduction}
          </p>
        )}
      </header>
      <Card>
        <CardContent>
          <form
            method="post"
            noValidate
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!isBusy) {
                void send();
              }
            }}
          >
            <LabelledField
              label={t("field-email")}
              required
              problem={wrong.has("email") ? t("invalid-email") : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  type="email"
                  autoComplete="email"
                  value={typed.email}
                  onChange={({ target }) => type({ email: target.value })}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
            {asked.map((field) => (
              <LabelledField
                key={field}
                label={t(`field-${field}`)}
                required={fieldUse(form, field) === "required"}
                problem={wrong.has(field) ? t(`invalid-${field}`) : undefined}
              >
                {(control) => (
                  <Input
                    {...control}
                    type={field === "phone" ? "tel" : "text"}
                    autoComplete={AUTOCOMPLETE[field]}
                    value={typed[field]}
                    onChange={({ target }) => type({ [field]: target.value })}
                    readOnly={isBusy}
                  />
                )}
              </LabelledField>
            ))}
            <LabelledField
              label={t("field-message")}
              required
              problem={wrong.has("message") ? t("invalid-message") : undefined}
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={6}
                  value={typed.message}
                  onChange={({ target }) => type({ message: target.value })}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
            <div aria-hidden="true" className="absolute -left-[9999px]">
              <input
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                aria-label={t("field-trap")}
                value={typed.trap}
                onChange={({ target }) => type({ trap: target.value })}
              />
            </div>
            {consentText !== null && (
              <div className="space-y-2">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id={consentId}
                    className="mt-0.5"
                    checked={hasConsent}
                    onCheckedChange={(isTicked) =>
                      setAcceptedText(isTicked ? consentText : null)
                    }
                    readOnly={isBusy}
                    aria-required
                    aria-invalid={wrong.has("hasConsent")}
                    aria-describedby={
                      wrong.has("hasConsent")
                        ? `${consentId}-problem`
                        : undefined
                    }
                  />
                  <Label
                    htmlFor={consentId}
                    className="block leading-normal wrap-anywhere whitespace-pre-line"
                  >
                    {consentText}
                  </Label>
                </div>
                {wrong.has("hasConsent") && (
                  <FormError id={`${consentId}-problem`}>
                    {t("form-consent-missing")}
                  </FormError>
                )}
              </div>
            )}
            {problem !== undefined && (
              <InlineAlert variant="destructive" title={t(problem)} />
            )}
            <BusyButton type="submit" busy={isBusy}>
              {t("form-send")}
            </BusyButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
