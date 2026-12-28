import { getLocale, getTranslations } from "next-intl/server";
import type { StatusChange } from "@/generated/prisma/client";
import { isCalendarDay } from "@/shared/lib/timezone";
import type {
  StatusHistoryValue,
  TransitionFieldView,
} from "../contracts/status-view.types";
import type { TransitionInputDefinition, Workflow } from "../define-workflow";
import { fieldViews } from "./field-views";
import { workflowLabels } from "./workflow-labels";

type KeptField = Pick<TransitionFieldView, "name" | "label"> &
  Partial<Pick<TransitionFieldView, "kind" | "options">>;

type Change = Pick<StatusChange, "transition" | "keptValues">;

const MAX_FRACTION_DIGITS = 20;

function describedFields(
  input: TransitionInputDefinition,
  label: (labelKey: string) => string,
): KeptField[] {
  if (input.form !== "custom") {
    return fieldViews(input, label);
  }
  const labelKeys = new Map(Object.entries(input.labels ?? {}));
  return Object.keys(input.schema.shape).map((name) => {
    const labelKey = labelKeys.get(name);
    return { name, label: labelKey === undefined ? name : label(labelKey) };
  });
}

function storedValues(keptValues: Change["keptValues"]): Map<string, unknown> {
  return new Map(
    Object.entries(keptValues ?? {}).filter(
      ([, value]) => value !== null && value !== "",
    ),
  );
}

function dayText(day: string, locale: string): string {
  // WHY: a day has no time zone, so it is read and written in the same one and never moves.
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

function numberText(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: MAX_FRACTION_DIGITS,
  }).format(value);
}

function stringText(
  { kind, options }: KeptField,
  value: string,
  locale: string,
): string {
  if (kind === "date" && isCalendarDay(value)) {
    return dayText(value, locale);
  }
  return options?.find((option) => option.value === value)?.label ?? value;
}

export async function keptValueTexts(
  workflow: Workflow,
): Promise<(change: Change) => StatusHistoryValue[]> {
  const t = await getTranslations("workflows");
  const locale = await getLocale();
  const label = await workflowLabels(workflow);
  const fieldsOf = new Map(
    Object.entries(workflow.transitions).map(([name, { input }]) => [
      name,
      input === undefined ? [] : describedFields(input, label),
    ]),
  );

  function textOf(field: KeptField, value: unknown): string {
    switch (typeof value) {
      case "boolean":
        return t(value ? "value-yes" : "value-no");
      case "number":
        return numberText(value, locale);
      case "string":
        return stringText(field, value, locale);
      default:
        return JSON.stringify(value);
    }
  }

  return ({ transition, keptValues }) => {
    const values = storedValues(keptValues);
    const known = (fieldsOf.get(transition ?? "") ?? []).filter(({ name }) =>
      values.has(name),
    );
    const knownNames = new Set(known.map(({ name }) => name));
    const removed = [...values.keys()]
      .filter((name) => !knownNames.has(name))
      .map((name): KeptField => ({ name, label: name }));
    return [...known, ...removed].map((field) => ({
      label: field.label,
      text: textOf(field, values.get(field.name)),
    }));
  };
}
