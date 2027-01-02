import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { recordVersion } from "@/shared/lib/commands/record-version";
import type { InquirySettingsView } from "../contracts/inquiry.types";

const KEEP_MONTHS_AT_START = 12;

export async function readSettings(
  db: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
): Promise<InquirySettingsView> {
  const row = await db.inquirySettings.findFirst({
    where: { organizationId },
    select: { keepMonths: true, updatedAt: true },
  });
  return row === null
    ? { version: null, keepMonths: KEEP_MONTHS_AT_START }
    : { version: recordVersion(row.updatedAt), keepMonths: row.keepMonths };
}
