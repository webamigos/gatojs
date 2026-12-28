import type {
  DeleteUploadResult,
  OpenUploadResult,
  SaveUploadInput,
  SaveUploadResult,
  ServerUploadContext,
  ServerUploadOptions,
} from "./contracts/server-upload.types";

export type {
  ApiKeyUploadContext,
  DeleteUploadResult,
  OpenUploadResult,
  SaveUploadErrorCode,
  SaveUploadInput,
  SaveUploadResult,
  ServerUploadContext,
  ServerUploadOptions,
  UploadStream,
  UploadTransaction,
} from "./contracts/server-upload.types";

export declare function saveUpload(
  context: ServerUploadContext,
  input: SaveUploadInput,
  options?: ServerUploadOptions,
): Promise<SaveUploadResult>;

export declare function openUpload(
  context: ServerUploadContext,
  id: string,
): Promise<OpenUploadResult>;

export declare function deleteUpload(
  context: ServerUploadContext,
  id: string,
  options?: ServerUploadOptions,
): Promise<DeleteUploadResult>;
