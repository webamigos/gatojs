import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { InquiryFormRow } from "../../contracts/form.types";
import { formUrl } from "../form-url";

export async function listFormsQuery(): Promise<InquiryFormRow[]> {
  throw new Error("not implemented");
}
