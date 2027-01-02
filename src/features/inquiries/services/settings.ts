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
  throw new Error("not implemented");
}
