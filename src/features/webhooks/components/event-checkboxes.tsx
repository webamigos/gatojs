"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/shared/lib/utils";
import type { WebhookEventOption } from "../contracts/webhook.types";
import { groupByModule } from "./endpoint-form-values";

interface EventCheckboxProps {
  name: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

function EventCheckbox({ name, description, ...state }: EventCheckboxProps) {
  const id = useId();
  const descriptionId = `${id}-description`;
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        aria-label={name}
        aria-describedby={description ? descriptionId : undefined}
        className="mt-0.5"
        {...state}
      />
      <label
        htmlFor={id}
        className={cn(
          "min-w-0 space-y-0.5 text-sm",
          state.disabled && "cursor-not-allowed text-muted-foreground",
        )}
      >
        <span className="block font-mono text-xs leading-5 wrap-anywhere">
          {name}
        </span>
        {description && (
          <span
            id={descriptionId}
            className="block text-xs text-muted-foreground"
          >
            {description}
          </span>
        )}
      </label>
    </div>
  );
}

function EventGroupFields({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-2 text-xs font-medium text-muted-foreground">
        {title}
      </legend>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {children}
    </fieldset>
  );
}

interface EventCheckboxesProps {
  events: WebhookEventOption[];
  unavailable: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

export function EventCheckboxes({
  events,
  unavailable,
  selected,
  onChange,
}: EventCheckboxesProps) {
  const t = useTranslations("webhooks");

  function toggle(name: string, checked: boolean) {
    onChange(
      checked ? [...selected, name] : selected.filter((item) => item !== name),
    );
  }

  return (
    <fieldset className="min-w-0 space-y-4">
      <legend className="mb-3 text-sm font-medium">{t("field-events")}</legend>
      {groupByModule(events).map((group) => (
        <EventGroupFields key={group.module} title={group.module}>
          {group.events.map(({ name, description }) => (
            <EventCheckbox
              key={name}
              name={name}
              description={description}
              checked={selected.includes(name)}
              onCheckedChange={(checked) => toggle(name, checked)}
            />
          ))}
        </EventGroupFields>
      ))}
      {unavailable.length > 0 && (
        <EventGroupFields
          title={t("events-unavailable")}
          note={t("events-unavailable-note")}
        >
          {unavailable.map((name) => (
            <EventCheckbox key={name} name={name} checked disabled />
          ))}
        </EventGroupFields>
      )}
    </fieldset>
  );
}
