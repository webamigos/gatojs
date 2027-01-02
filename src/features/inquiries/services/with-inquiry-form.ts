import { recordVersion } from "@/shared/lib/commands/record-version";
import { runWithoutSession } from "@/shared/lib/auth/without-session";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import type { FormFields } from "../contracts/form.types";
import { readFormAddress } from "./form-address";
import { FORM_FIELDS, toFormFields } from "./form-fields";

export interface OpenInquiryForm extends FormFields {
  id: string;
  organizationId: string;
  version: string;
}

export type InquiryFormAnswer<T> =
  { status: "open"; value: T } | { status: "closed" };

const CLOSED = { status: "closed" } as const;

export async function withInquiryForm<T>(
  address: unknown,
  fn: (form: OpenInquiryForm) => Promise<T>,
): Promise<InquiryFormAnswer<T>> {
  const claim = isModuleEnabled("inquiries") ? readFormAddress(address) : null;
  if (claim === null) {
    return CLOSED;
  }
  const { organizationId, key } = claim;
  const row = await prisma.inquiryForm.findFirst({
    where: { organizationId, key, closedAt: null },
    select: { ...FORM_FIELDS, id: true, updatedAt: true },
  });
  if (row === null) {
    return CLOSED;
  }
  const form = {
    ...toFormFields(row),
    id: row.id,
    organizationId,
    version: recordVersion(row.updatedAt),
  };
  const value = await runInRequestOrganization({ organizationId }, () =>
    runWithoutSession(() => fn(form)),
  );
  return { status: "open", value };
}
