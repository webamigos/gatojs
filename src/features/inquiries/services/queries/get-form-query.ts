import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { InquiryFormDetails } from "../../contracts/form.types";
import { FORM_FIELDS, toFormFields } from "../form-fields";
import { formUrl } from "../form-url";

export async function getFormQuery(
  id: string,
): Promise<InquiryFormDetails | null> {
  throw new Error("not implemented");
}
