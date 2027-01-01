import { modules } from "@/modules.data.generated";
import { logger } from "@/shared/lib/logger";
import type {
  ModuleDef,
  ModuleUploadPurpose,
} from "@/shared/lib/modules/define-module";

export const FORBIDDEN_MIME_TYPES: readonly string[] = [
  "image/svg+xml",
  "text/html",
  "text/css",
  "application/xhtml+xml",
  "application/xml",
  "text/xml",
  "text/xsl",
];

const SCRIPT_OR_XML_TYPE = /javascript|ecmascript|jscript|livescript|[+/]xml$/;

export function mimeTypeEssence(mimeType: string): string {
  return mimeType.replace(/;.*/, "").trim().toLowerCase();
}

export function isForbiddenMimeType(mimeType: string): boolean {
  const essence = mimeTypeEssence(mimeType);
  return (
    FORBIDDEN_MIME_TYPES.includes(essence) || SCRIPT_OR_XML_TYPE.test(essence)
  );
}

// WHY: Upload.size is a 32-bit integer column, so a bigger file is stored but cannot be recorded.
const MAX_RECORDABLE_BYTES = 2_147_483_647;

const NAMESPACE_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;

function declaredMimeTypes(purpose: ModuleUploadPurpose): string[] {
  const textFormats = purpose.textFormats ?? [];
  return [
    ...purpose.mimeTypes,
    ...textFormats.map((format) => format.mimeType),
  ];
}

function isFileSize(maxBytes: number): boolean {
  return Number.isInteger(maxBytes) && maxBytes > 0;
}

function assertRecordableMaxBytes({
  key,
  maxBytes,
}: ModuleUploadPurpose): void {
  if (maxBytes > MAX_RECORDABLE_BYTES) {
    throw new Error(
      `Upload purpose ${key} allows ${maxBytes} bytes, the limit is ${MAX_RECORDABLE_BYTES}`,
    );
  }
  if (!isFileSize(maxBytes)) {
    throw new Error(
      `Upload purpose ${key} has an invalid maxBytes: ${maxBytes}`,
    );
  }
}

function collectPurposes(): ModuleUploadPurpose[] {
  const purposes: ModuleUploadPurpose[] = [];
  const seenKeys = new Set<string>();
  const definitions: readonly ModuleDef[] = modules;
  for (const definition of definitions) {
    for (const purpose of definition.uploadPurposes ?? []) {
      if (seenKeys.has(purpose.key)) {
        throw new Error(`Duplicate upload purpose key: ${purpose.key}`);
      }
      const forbidden = declaredMimeTypes(purpose).find(isForbiddenMimeType);
      if (forbidden) {
        throw new Error(
          `Upload purpose ${purpose.key} declares forbidden type ${forbidden}`,
        );
      }
      seenKeys.add(purpose.key);
      purposes.push(purpose);
    }
  }
  return purposes;
}

function assertNoModuleKeyCollision(purposeKey: string): void {
  const definitions: readonly ModuleDef[] = modules;
  if (definitions.some((definition) => definition.key === purposeKey)) {
    throw new Error(
      `Upload purpose key ${purposeKey} collides with module key ${purposeKey}`,
    );
  }
}

function assertNamespaceShape(purposeKey: string): void {
  if (!NAMESPACE_PATTERN.test(purposeKey)) {
    throw new Error(
      `Upload purpose key ${purposeKey} is not a valid storage namespace`,
    );
  }
}

export function validateUploadPurposes(): void {
  for (const purpose of collectPurposes()) {
    assertNoModuleKeyCollision(purpose.key);
    assertNamespaceShape(purpose.key);
    assertRecordableMaxBytes(purpose);
  }
}

export function listUploadPurposes(): ModuleUploadPurpose[] {
  const valid: ModuleUploadPurpose[] = [];
  for (const purpose of collectPurposes()) {
    assertNoModuleKeyCollision(purpose.key);
    const maxBytes = Math.min(purpose.maxBytes, MAX_RECORDABLE_BYTES);
    if (!NAMESPACE_PATTERN.test(purpose.key)) {
      logger.error("Upload purpose skipped: not a valid storage namespace", {
        purposeKey: purpose.key,
      });
    } else if (!isFileSize(maxBytes)) {
      logger.error("Upload purpose skipped: invalid maxBytes", {
        purposeKey: purpose.key,
      });
    } else {
      valid.push({ ...purpose, maxBytes });
    }
  }
  return valid;
}

export function resolveUploadPurpose(key: string): ModuleUploadPurpose | null {
  return listUploadPurposes().find((purpose) => purpose.key === key) ?? null;
}

export function isServerPurpose(key: string): boolean {
  return resolveUploadPurpose(key)?.visibility === "server";
}

export function maxUploadBytes(): number {
  return Math.max(
    0,
    ...listUploadPurposes()
      .filter(({ visibility }) => visibility !== "server")
      .map(({ maxBytes }) => maxBytes),
  );
}
