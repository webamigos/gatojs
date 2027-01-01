import {
  failure as codedFailure,
  resolveCommandResult,
} from "@/shared/lib/commands/command-errors";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { forgetRequestAuth } from "@/shared/lib/auth/request-auth";
import {
  assertServiceModeConfirmed,
  ServiceModeConfirmationError,
} from "@/shared/lib/auth/service-mode";
import type { SaveUploadErrorCode } from "../../contracts/server-upload.types";
import {
  rawUploadSchema,
  uploadFormSchema,
} from "../../contracts/upload.schemas";
import type { CreateUploadResult } from "../../contracts/upload.types";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import {
  storeUpload,
  UploadAbortedError,
  type RequestedUpload,
} from "../store-upload";
import { isServerPurpose } from "../upload-purposes";
import {
  contentOfBody,
  contentOfFile,
  type UploadContent,
} from "../upload-content";

const WHOLE_NUMBER = /^\d+$/;

type UploadFailure = Exclude<CreateUploadResult, { status: 201 }>;
type RefusedStatus = Exclude<UploadFailure["status"], 499>;

const ANSWERS: Record<SaveUploadErrorCode, [RefusedStatus, string]> = {
  "uploads.invalid-input": [400, "invalid_input"],
  "uploads.unknown-purpose": [400, "unknown_purpose"],
  "uploads.empty": [400, "empty"],
  "uploads.too-large": [413, "too_large"],
  "uploads.unsupported-type": [415, "unsupported_type"],
  "uploads.invalid-image": [400, "invalid_image"],
  "uploads.incomplete": [400, "invalid_input"],
  "uploads.exists": [500, "storage_failed"],
  "uploads.resize-unavailable": [500, "resize_unavailable"],
  "uploads.storage-failed": [500, "storage_failed"],
};

class ChangedAccessError extends Error {
  name = "ChangedAccessError";

  constructor(readonly refusal: UploadFailure) {
    super("The access of the sender changed while the body was arriving");
  }
}

function readConfirmation(raw: unknown): unknown {
  if (typeof raw !== "string") {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function failure(status: RefusedStatus, error: string): UploadFailure {
  return { status, body: { error } };
}

async function authorizeUpload(
  confirmation: unknown,
): Promise<
  { ok: true; context: OrgContext } | { ok: false; refusal: UploadFailure }
> {
  if (!isModuleEnabled("uploads")) {
    return { ok: false, refusal: failure(404, "not_found") };
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return { ok: false, refusal: failure(access.status, "unauthorized") };
  }
  try {
    assertServiceModeConfirmed(access.context, readConfirmation(confirmation));
  } catch (error) {
    if (error instanceof ServiceModeConfirmationError) {
      const resolved = await resolveCommandResult(
        codedFailure(error.code ?? error.message),
      );
      return {
        ok: false,
        refusal: failure(403, resolved.error ?? error.message),
      };
    }
    throw error;
  }
  return access;
}

function isSameAccess(before: OrgContext, now: OrgContext): boolean {
  return (
    before.userId === now.userId &&
    before.organizationId === now.organizationId &&
    before.serviceMode === now.serviceMode
  );
}

async function assertSameAccess(
  before: OrgContext,
  confirmation: unknown,
): Promise<void> {
  forgetRequestAuth();
  const access = await withoutTenantScope(
    "uploads: another organization may be active after the body has arrived",
    () => authorizeUpload(confirmation),
  );
  if (!access.ok) {
    throw new ChangedAccessError(access.refusal);
  }
  if (!isSameAccess(before, access.context)) {
    throw new ChangedAccessError(failure(403, "unauthorized"));
  }
}

export async function createUpload(
  formData: FormData,
): Promise<CreateUploadResult> {
  const access = await authorizeUpload(formData.get("serviceModeConfirmation"));
  if (!access.ok) {
    return access.refusal;
  }
  return runInRequestOrganization(access.context, async () => {
    const parsed = uploadFormSchema.safeParse({
      file: formData.get("file"),
      purpose: formData.get("purpose"),
    });
    if (!parsed.success) {
      return failure(400, "invalid_input");
    }
    const { file, purpose } = parsed.data;
    return answerStoredUpload(access.context, {
      fileName: file.name,
      purpose,
      content: contentOfFile(file),
    });
  });
}

export async function createRawUpload(
  request: Request,
): Promise<CreateUploadResult> {
  const content = contentOfBody(
    request.body ?? new Blob().stream(),
    Number(request.headers.get("content-length")),
    request.signal,
  );
  try {
    return await receiveRawUpload(request, content);
  } finally {
    void content.dropRest();
  }
}

async function receiveRawUpload(
  { headers, signal, url }: Request,
  content: UploadContent,
): Promise<CreateUploadResult> {
  if (!WHOLE_NUMBER.test(String(headers.get("content-length")))) {
    return failure(411, "length_required");
  }
  const confirmation = headers.get("x-service-mode-confirmation");
  const access = await authorizeUpload(confirmation);
  if (!access.ok) {
    return access.refusal;
  }
  return runInRequestOrganization(access.context, async () => {
    const parsed = rawUploadSchema.safeParse({
      contentType: headers.get("content-type"),
      fileName: headers.get("x-file-name"),
      purpose: new URL(url).searchParams.get("purpose"),
    });
    if (!parsed.success) {
      return failure(400, "invalid_input");
    }
    return answerStoredUpload(access.context, {
      fileName: parsed.data.fileName,
      purpose: parsed.data.purpose,
      content,
      signal,
      beforeRecord: () => assertSameAccess(access.context, confirmation),
    });
  });
}

async function answerStoredUpload(
  context: OrgContext,
  incoming: RequestedUpload,
): Promise<CreateUploadResult> {
  if (isServerPurpose(incoming.purpose)) {
    return failure(...ANSWERS["uploads.unknown-purpose"]);
  }
  try {
    const stored = await storeUpload(context, incoming);
    return stored.ok
      ? { status: 201, body: stored.upload }
      : failure(...ANSWERS[stored.code]);
  } catch (error) {
    if (error instanceof UploadAbortedError) {
      return { status: 499, body: null };
    }
    if (error instanceof ChangedAccessError) {
      return error.refusal;
    }
    throw error;
  }
}
