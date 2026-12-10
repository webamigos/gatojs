import {
  getObject,
  organizationScope,
  putObject,
  type StoredObject,
} from "@/features/storage/api";

const REPORT_CONTENT_TYPE = "text/csv";

export async function writeReport(
  context: { organizationId: string },
  key: string,
  body: Uint8Array,
): Promise<void> {
  await putObject(organizationScope(context), key, body, REPORT_CONTENT_TYPE);
}

export async function readReport(
  context: { organizationId: string },
  key: string,
): Promise<StoredObject | null> {
  return getObject(organizationScope(context), key);
}
