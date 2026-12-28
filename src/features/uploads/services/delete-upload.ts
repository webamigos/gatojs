import { organizationScope, type StorageScope } from "@/features/storage/api";
import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import { isId } from "@/shared/lib/ids";
import { collectAudit, currentImport } from "@/shared/lib/import/import-scope";
import type {
  DeleteUploadResult,
  ServerUploadContext,
  ServerUploadOptions,
  UploadTransaction,
} from "../contracts/server-upload.types";
import {
  deleteStoredObject,
  isKeyInScope,
  type StoredUpload,
} from "./stored-object";
import { resolveUploadOrigin } from "./upload-origin";
import { inUploadTransaction, isDryRun, once } from "./upload-transaction";

const NOT_FOUND: DeleteUploadResult = { ok: false, code: "uploads.not-found" };

async function deleteFileAfterCommit(
  scope: StorageScope,
  upload: StoredUpload,
  callerTx: UploadTransaction | undefined,
): Promise<void> {
  const runningImport = currentImport();
  if (callerTx === undefined || runningImport === undefined) {
    return deleteStoredObject(scope, upload);
  }
  // WHY: an import step calls afterCommit before its row is committed. This queue runs after
  // the commit, and is dropped when the row fails.
  collectAudit(runningImport, () => deleteStoredObject(scope, upload));
}

async function deleteRow(
  tx: UploadTransaction,
  context: ServerUploadContext,
  id: string,
) {
  const where = { id, organizationId: context.organizationId };
  const upload = await tx.upload.findFirst({ where });
  if (!upload || !isKeyInScope(organizationScope(context), upload)) {
    return null;
  }
  const { count } = await tx.upload.deleteMany({ where });
  if (count === 0) {
    return null;
  }
  const origin = await resolveUploadOrigin(tx, context);
  const announcement = await emitEvent(
    origin.event,
    "uploads.deleted",
    { uploadId: upload.id },
    { tx },
  );
  return { upload, origin, announcement };
}

export async function deleteUpload(
  context: ServerUploadContext,
  id: string,
  { tx: callerTx }: ServerUploadOptions = {},
): Promise<DeleteUploadResult> {
  if (!isId(id)) {
    return NOT_FOUND;
  }
  const dryRun = isDryRun();
  const deleted = await inUploadTransaction(callerTx, (tx) =>
    deleteRow(tx, context, id),
  );
  if (!deleted) {
    return NOT_FOUND;
  }
  const { upload, origin, announcement } = deleted;
  const afterCommit = once(async () => {
    if (!dryRun) {
      await deleteFileAfterCommit(organizationScope(context), upload, callerTx);
    }
    await trackAudit({
      ...origin.audit,
      action: "upload.deleted",
      entityType: "upload",
      entityId: upload.id,
      oldData: { purpose: upload.purpose, key: upload.key, size: upload.size },
    });
    await announcement.afterCommit();
  });
  if (callerTx === undefined) {
    await afterCommit();
  }
  return { ok: true, afterCommit };
}
