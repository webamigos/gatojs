"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BusyButton } from "@/shared/components/busy-button";
import type { OperationResult } from "@/shared/types/common";
import type { WebhooksErrorCode } from "../contracts/error-codes";
import { DESCRIPTION_MAX_LENGTH } from "../contracts/limits";
import type { WebhookEventOption } from "../contracts/webhook.types";
import type { EndpointFormValues } from "./endpoint-form-values";
import { EndpointUrlField } from "./endpoint-url-field";
import { EventCheckboxes } from "./event-checkboxes";
import type { WebhookAction, WebhookCommand } from "./use-webhook-action";

const URL_REFUSALS: readonly (string | undefined)[] = [
  "webhooks.invalid-url",
  "webhooks.host-not-allowed",
] satisfies WebhooksErrorCode[];

interface EndpointFormProps<TInput, TData> {
  initial: EndpointFormValues;
  events: WebhookEventOption[];
  unavailableEvents?: string[];
  urlLocked?: boolean;
  submitLabel: string;
  action: WebhookAction;
  command: WebhookCommand<TInput, TData>;
  toInput: (
    values: EndpointFormValues,
    opened: EndpointFormValues,
  ) => TInput | null;
  onSuccess: (data: TData | undefined) => void;
}

export function EndpointForm<TInput, TData>({
  initial,
  events,
  unavailableEvents = [],
  urlLocked = false,
  submitLabel,
  action,
  command,
  toInput,
  onSuccess,
}: EndpointFormProps<TInput, TData>) {
  const t = useTranslations("webhooks");
  const descriptionId = useId();
  const urlInput = useRef<HTMLInputElement>(null);
  const { execute, showRefusal, busy, dialog } = action;
  const [opened] = useState(initial);
  const [values, setValues] = useState(opened);
  const [urlError, setUrlError] = useState<string | null>(null);
  const input = toInput(values, opened);

  function change(changes: Partial<EndpointFormValues>) {
    setValues((current) => ({ ...current, ...changes }));
  }

  function showUrlRefusal(result: OperationResult<TData>) {
    if (result.error !== undefined && URL_REFUSALS.includes(result.code)) {
      setUrlError(result.error);
      urlInput.current?.focus();
      return;
    }
    showRefusal(result);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (input === null) {
      return;
    }
    setUrlError(null);
    await execute(command, input, { onSuccess, onRefused: showUrlRefusal });
  }

  return (
    <>
      <form noValidate onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="-mx-4 min-h-0 space-y-4 overflow-y-auto px-4 pb-4">
          <EndpointUrlField
            inputRef={urlInput}
            value={values.url}
            onChange={(url) => {
              setUrlError(null);
              change({ url });
            }}
            error={urlError}
            readOnly={urlLocked}
          />
          <div className="space-y-2">
            <Label htmlFor={descriptionId}>{t("field-description")}</Label>
            <Input
              id={descriptionId}
              value={values.description}
              onChange={(event) => change({ description: event.target.value })}
              maxLength={DESCRIPTION_MAX_LENGTH}
              autoComplete="off"
            />
          </div>
          <EventCheckboxes
            events={events}
            unavailable={unavailableEvents}
            selected={values.events}
            onChange={(selected) => change({ events: selected })}
          />
        </div>
        <DialogFooter>
          <BusyButton
            type="submit"
            busy={busy}
            disabled={input === null}
            focusableWhenDisabled={busy}
          >
            {submitLabel}
          </BusyButton>
        </DialogFooter>
      </form>
      {dialog}
    </>
  );
}
