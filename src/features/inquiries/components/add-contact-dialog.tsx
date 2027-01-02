"use client";

import { useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import { splitName } from "../contracts/inquiry-sender";
import {
  createContactSchema,
  type CreateContactInput,
} from "../contracts/inquiry.schemas";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { createContactCommand } from "../services/commands/create-contact-command";
import { LabelledField } from "./labelled-field";
import { useInquiriesAction } from "./use-inquiries-action";

interface AddContactDialogProps {
  inquiry: Pick<InquiryDetails, "id" | "name" | "email" | "phone" | "company">;
  onClose: () => void;
}

type CompanyKind = CreateContactInput["company"]["kind"];

const COMPANY_KINDS = ["none", "new", "existing"] as const;

const FIELDS = [
  {
    name: "firstName",
    label: "field-first-name",
    problem: "invalid-first-name",
    type: "text",
  },
  {
    name: "lastName",
    label: "field-last-name",
    problem: "invalid-last-name",
    type: "text",
  },
  {
    name: "email",
    label: "field-email",
    problem: "invalid-email",
    type: "email",
  },
  {
    name: "phone",
    label: "field-phone",
    problem: "invalid-contact-phone",
    type: "tel",
  },
] as const;

const searchCompanies = fetchOptions("/api/contacts/companies/options");

export function AddContactDialog({ inquiry, onClose }: AddContactDialogProps) {
  const t = useTranslations("inquiries");
  const tc = useTranslations("common");
  const router = useRouter();
  const { send, isBusy, dialog } = useInquiriesAction();
  const typedCompany = inquiry.company;
  const [person, setPerson] = useState(() => ({
    ...splitName(inquiry.name),
    email: inquiry.email ?? "",
    phone: inquiry.phone ?? "",
  }));
  const [companyKind, setCompanyKind] = useState<CompanyKind>(
    typedCompany === null ? "none" : "new",
  );
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());

  function chosenCompany() {
    switch (companyKind) {
      case "new":
        return { kind: companyKind, name: typedCompany ?? "" };
      case "existing":
        return { kind: companyKind, id: companyId ?? "" };
      default:
        return { kind: companyKind };
    }
  }

  function save() {
    const input = { id: inquiry.id, ...person, company: chosenCompany() };
    const { error } = createContactSchema.safeParse(input);
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (error === undefined) {
      void send(createContactCommand, input, () => {
        toast.success(t("contact-added"));
        router.refresh();
        onClose();
      });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    flushSync(save);
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent>
        <form method="post" noValidate className="space-y-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t("contact-add")}</DialogTitle>
          </DialogHeader>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {FIELDS.map(({ name, label, problem, type }) => (
              <LabelledField
                key={name}
                label={t(label)}
                problem={wrong.has(name) ? t(problem) : undefined}
              >
                {(control) => (
                  <Input
                    {...control}
                    type={type}
                    value={person[name]}
                    onChange={({ target: { value } }) =>
                      setPerson((typed) => ({ ...typed, [name]: value }))
                    }
                    readOnly={isBusy}
                  />
                )}
              </LabelledField>
            ))}
          </div>
          <RadioGroup
            aria-label={t("field-company-choice")}
            value={companyKind}
            onValueChange={(kind) => setCompanyKind(kind as CompanyKind)}
            readOnly={isBusy}
          >
            {COMPANY_KINDS.filter(
              (kind) => kind !== "new" || typedCompany !== null,
            ).map((kind) => (
              <Label key={kind} className="flex items-start gap-2 font-normal">
                <RadioGroupItem value={kind} />
                <span className="min-w-0 wrap-anywhere">
                  {t(`company-${kind}`, { name: typedCompany ?? "" })}
                </span>
              </Label>
            ))}
          </RadioGroup>
          {companyKind === "existing" && (
            <LabelledField
              label={t("company-existing-label")}
              required
              problem={
                wrong.has("company") ? t("invalid-company-choice") : undefined
              }
            >
              {(control) => (
                <SearchableSelect
                  {...control}
                  value={companyId}
                  onChange={setCompanyId}
                  search={searchCompanies}
                  readOnly={isBusy}
                />
              )}
            </LabelledField>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={onClose}
            >
              {tc("cancel")}
            </Button>
            <BusyButton type="submit" busy={isBusy}>
              {t("contact-add")}
            </BusyButton>
          </DialogFooter>
        </form>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}
