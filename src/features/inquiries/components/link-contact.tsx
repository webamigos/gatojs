"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import type { ContactMatch, InquiryDetails } from "../contracts/inquiry.types";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { AddContactDialog } from "./add-contact-dialog";
import { useInquiriesAction } from "./use-inquiries-action";

interface LinkContactProps {
  inquiry: Pick<InquiryDetails, "id" | "name" | "email" | "phone" | "company">;
  matches: readonly ContactMatch[];
}

export function LinkContact({ inquiry, matches }: LinkContactProps) {
  const t = useTranslations("inquiries");
  const router = useRouter();
  const { send, isBusy, dialog } = useInquiriesAction();
  const [isAdding, setIsAdding] = useState(false);

  function link({ personId, company }: ContactMatch) {
    void send(
      linkContactCommand,
      { id: inquiry.id, personId, companyId: company?.id ?? null },
      () => {
        toast.success(t("contact-linked"));
        router.refresh();
      },
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {matches.length === 0 ? t("contact-none") : t("contact-matches")}
      </p>
      {matches.length > 0 && (
        <ul className="divide-y">
          {matches.map((match) => {
            const { personId, personName: person, company } = match;
            const name =
              company === null
                ? person
                : t("contact-of", { person, company: company.name });
            return (
              <li
                key={`${personId}:${company?.id}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0 wrap-anywhere">{name}</span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t("contact-link-of", { name })}
                  disabled={isBusy}
                  onClick={() => link(match)}
                >
                  {t("contact-link")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant="outline"
        disabled={isBusy}
        onClick={() => setIsAdding(true)}
      >
        {t("contact-add")}
      </Button>
      {isAdding && (
        <AddContactDialog
          inquiry={inquiry}
          onClose={() => setIsAdding(false)}
        />
      )}
      {dialog}
    </div>
  );
}
