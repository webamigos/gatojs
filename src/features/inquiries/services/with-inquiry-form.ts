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
  throw new Error("not implemented");
}
