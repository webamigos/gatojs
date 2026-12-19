"use client";

import { useCallback, useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  useForm,
  type FieldErrors,
  type Resolver,
  type UseFormReturn,
} from "react-hook-form";
import { Link } from "@/i18n/routing";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  signupFieldRequiredMessageKey,
  signupFieldSchema,
  type SignupFieldDefinition,
} from "@/shared/lib/modules/signup-fields";

type RawValue = string | boolean | undefined;
export type SignupFieldFormValues = Record<string, RawValue>;
export type SignupFieldsForm = UseFormReturn<SignupFieldFormValues>;

const CONSENT_OUTDATED_ERROR = "consent-outdated";
const REQUIRED_ERROR = "required";
const CONSENT_LINK_TAGS = ["terms", "link"] as const;

function inputName(index: number): string {
  return `signup-field-${index}`;
}

function wireValue(field: SignupFieldDefinition, raw: RawValue): unknown {
  if (field.kind === "consent") {
    return raw === true ? field.consent?.version : undefined;
  }
  if (field.kind === "checkbox") {
    return raw === true ? true : undefined;
  }
  return raw === "" ? undefined : raw;
}

function initialValue(field: SignupFieldDefinition): RawValue {
  if (field.kind === "consent") {
    return false;
  }
  if (field.kind === "checkbox") {
    return field.defaultValue === true;
  }
  return typeof field.defaultValue === "string" ? field.defaultValue : "";
}

function isFieldValid(field: SignupFieldDefinition, raw: RawValue): boolean {
  const value = wireValue(field, raw);
  if (value === undefined) {
    return !field.required;
  }
  return signupFieldSchema(field).safeParse(value).success;
}

function signupFieldsResolver(
  fields: readonly SignupFieldDefinition[],
): Resolver<SignupFieldFormValues> {
  return async (values) => {
    const errors: FieldErrors<SignupFieldFormValues> = {};
    fields.forEach((field, index) => {
      const name = inputName(index);
      if (!isFieldValid(field, values[name])) {
        const missing = wireValue(field, values[name]) === undefined;
        errors[name] = {
          type: missing && field.required ? REQUIRED_ERROR : "invalid",
          message: "",
        };
      }
    });
    return Object.keys(errors).length === 0
      ? { values, errors: {} }
      : { values: {}, errors };
  };
}

export function wireSignupFieldValues(
  fields: readonly SignupFieldDefinition[],
  values: SignupFieldFormValues,
): Record<string, unknown> {
  const entries = fields.flatMap((field, index) => {
    const value = wireValue(field, values[inputName(index)]);
    return value === undefined ? [] : [[field.id, value] as const];
  });
  return Object.fromEntries(entries);
}

export function useSignupFieldsForm(fields: readonly SignupFieldDefinition[]): {
  form: SignupFieldsForm;
  collect: () => Promise<Record<string, unknown> | null>;
  showServerError: (input: {
    fieldId: unknown;
    consentOutdated: boolean;
  }) => boolean;
} {
  const resolver = useMemo(() => signupFieldsResolver(fields), [fields]);
  const defaultValues = useMemo(
    () =>
      Object.fromEntries(
        fields.map((field, index) => [inputName(index), initialValue(field)]),
      ),
    [fields],
  );
  const form = useForm<SignupFieldFormValues>({ resolver, defaultValues });

  const collect = useCallback(async () => {
    if (!(await form.trigger())) {
      return null;
    }
    return wireSignupFieldValues(fields, form.getValues());
  }, [fields, form]);

  const showServerError = useCallback(
    ({
      fieldId,
      consentOutdated,
    }: {
      fieldId: unknown;
      consentOutdated: boolean;
    }) => {
      const index = fields.findIndex((field) => field.id === fieldId);
      if (index === -1) {
        return false;
      }
      form.setError(
        inputName(index),
        { type: consentOutdated ? CONSENT_OUTDATED_ERROR : "server" },
        { shouldFocus: true },
      );
      return true;
    },
    [fields, form],
  );

  return { form, collect, showServerError };
}

function ConsentLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  if (href.startsWith("/")) {
    return (
      <Link
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline"
      >
        {children}
      </Link>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline"
    >
      {children}
    </a>
  );
}

function FieldError({
  type,
  requiredMessage,
}: {
  type: string | undefined;
  requiredMessage: string | undefined;
}) {
  const t = useTranslations();
  if (type === undefined) {
    return null;
  }
  if (
    type === REQUIRED_ERROR &&
    requiredMessage !== undefined &&
    t.has(requiredMessage)
  ) {
    return <p className="text-xs text-destructive">{t(requiredMessage)}</p>;
  }
  return (
    <p className="text-xs text-destructive">
      {type === CONSENT_OUTDATED_ERROR
        ? t("auth.error-consent-outdated")
        : t("auth.error-signup-field-invalid")}
    </p>
  );
}

function FieldHelp({ messageKey }: { messageKey: string | undefined }) {
  const t = useTranslations();
  if (messageKey === undefined) {
    return null;
  }
  return <p className="text-xs text-muted-foreground">{t(messageKey)}</p>;
}

interface SignupFieldInputProps {
  field: SignupFieldDefinition;
  name: string;
  form: SignupFieldsForm;
}

function CheckboxFieldInput({ field, name, form }: SignupFieldInputProps) {
  const t = useTranslations();
  const error = form.formState.errors[name]?.type;
  const href = field.consent?.href;
  const label =
    field.kind === "consent" && href !== undefined
      ? t.rich(
          field.label,
          Object.fromEntries(
            CONSENT_LINK_TAGS.map((tag) => [
              tag,
              (chunks: ReactNode) => (
                <ConsentLink href={href}>{chunks}</ConsentLink>
              ),
            ]),
          ),
        )
      : t(field.label);
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2">
        <input
          id={name}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          aria-invalid={error !== undefined}
          {...form.register(name)}
        />
        <Label htmlFor={name} className="text-sm font-normal leading-snug">
          {label}
        </Label>
      </div>
      <FieldHelp messageKey={field.help} />
      <FieldError
        type={error}
        requiredMessage={signupFieldRequiredMessageKey(field)}
      />
    </div>
  );
}

function SelectFieldInput({ field, name, form }: SignupFieldInputProps) {
  const t = useTranslations();
  const error = form.formState.errors[name]?.type;
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{t(field.label)}</Label>
      <select
        id={name}
        className="h-8 w-full rounded-lg border border-input bg-card px-2.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
        aria-invalid={error !== undefined}
        {...form.register(name)}
      >
        <option value="" />
        {(field.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {t(option.label)}
          </option>
        ))}
      </select>
      <FieldHelp messageKey={field.help} />
      <FieldError
        type={error}
        requiredMessage={signupFieldRequiredMessageKey(field)}
      />
    </div>
  );
}

function TextFieldInput({ field, name, form }: SignupFieldInputProps) {
  const t = useTranslations();
  const error = form.formState.errors[name]?.type;
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{t(field.label)}</Label>
      <Input
        id={name}
        type={field.kind}
        aria-invalid={error !== undefined}
        {...form.register(name)}
      />
      <FieldHelp messageKey={field.help} />
      <FieldError
        type={error}
        requiredMessage={signupFieldRequiredMessageKey(field)}
      />
    </div>
  );
}

function SignupFieldInput(props: SignupFieldInputProps) {
  if (props.field.kind === "checkbox" || props.field.kind === "consent") {
    return <CheckboxFieldInput {...props} />;
  }
  if (props.field.kind === "select") {
    return <SelectFieldInput {...props} />;
  }
  return <TextFieldInput {...props} />;
}

export function SignupFieldInputs({
  fields,
  form,
}: {
  fields: readonly SignupFieldDefinition[];
  form: SignupFieldsForm;
}) {
  return (
    <>
      {fields.map((field, index) => (
        <SignupFieldInput
          key={field.id}
          field={field}
          name={inputName(index)}
          form={form}
        />
      ))}
    </>
  );
}
