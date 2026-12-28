import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { prisma } from "@/shared/lib/prisma";
import type { UploadResponse } from "./upload.types";

export interface ApiKeyUploadContext {
  readonly organizationId: string;
  readonly apiKeyId: string;
}

export type ServerUploadContext =
  OrgContext | OrganizationJobContext | ApiKeyUploadContext;

export interface UploadStream {
  stream: ReadableStream<Uint8Array>;
  size: number;
}

export interface SaveUploadInput {
  purpose: string;
  fileName: string;
  content: Uint8Array | UploadStream;
  id?: string;
}

export type UploadTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export interface ServerUploadOptions {
  tx?: UploadTransaction;
}

export interface SaveUploadOptions extends ServerUploadOptions {
  signal?: AbortSignal;
}

export type SaveUploadErrorCode =
  | "uploads.invalid-input"
  | "uploads.unknown-purpose"
  | "uploads.empty"
  | "uploads.too-large"
  | "uploads.unsupported-type"
  | "uploads.invalid-image"
  | "uploads.incomplete"
  | "uploads.exists"
  | "uploads.resize-unavailable"
  | "uploads.storage-failed";

export type SaveUploadResult =
  | { ok: true; upload: UploadResponse; afterCommit(): Promise<void> }
  | { ok: false; code: SaveUploadErrorCode };

export type OpenUploadResult =
  | { ok: true; upload: UploadResponse; body: ReadableStream<Uint8Array> }
  | { ok: false; code: "uploads.not-found" };

export type DeleteUploadResult =
  | { ok: true; afterCommit(): Promise<void> }
  | { ok: false; code: "uploads.not-found" };
