"use client";

import { useId, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import {
  AMOUNT_MAX,
  TITLE_MAX_LENGTH,
  type CreateRequestInput,
} from "../contracts/request.schemas";
import { createRequestCommand } from "../services/commands/create-request-command";

interface CreateRequestFormProps {
  nextNumber: string | null;
  canSetNumber: boolean;
}

export function CreateRequestForm({
  nextNumber,
  canSetNumber,
}: CreateRequestFormProps) {
  const t = useTranslations("requests");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const id = useId();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("0");
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(input: CreateRequestInput) {
    const result = await run(createRequestCommand, input);
    if (result === null) {
      return;
    }
    if (!result.success) {
      toast.error(result.error ?? te("generic"));
      return;
    }
    toast.success(
      t("created-success", { number: result.data?.number ?? number }),
    );
    setTitle("");
    setAmount("0");
    setNumber("");
    router.refresh();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await save({
        title,
        amount: Number(amount),
        number: number.trim() || undefined,
      });
    } catch {
      toast.error(te("connection"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} className="max-w-lg space-y-4">
        <div className="space-y-2">
          <Label htmlFor={`${id}-title`}>{t("field-title")}</Label>
          <Input
            id={`${id}-title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-amount`}>{t("field-amount")}</Label>
          <Input
            id={`${id}-amount`}
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            min={0}
            max={AMOUNT_MAX}
            step={1}
            required
          />
        </div>
        {canSetNumber && (
          <div className="space-y-2">
            <Label htmlFor={`${id}-number`}>{t("field-number")}</Label>
            <Input
              id={`${id}-number`}
              aria-describedby={
                nextNumber === null ? undefined : `${id}-number-hint`
              }
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              autoComplete="off"
            />
            {nextNumber !== null && (
              <p
                id={`${id}-number-hint`}
                className="text-xs text-muted-foreground"
              >
                {t("number-hint", { number: nextNumber })}
              </p>
            )}
          </div>
        )}
        <BusyButton type="submit" busy={busy} disabled={!title.trim()}>
          {t("create")}
        </BusyButton>
      </form>
      {dialog}
    </>
  );
}
