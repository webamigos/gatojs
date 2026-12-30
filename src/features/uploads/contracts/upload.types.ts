export interface UploadResponse {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export type CreateUploadResult =
  | { status: 201; body: UploadResponse }
  | {
      status: 400 | 401 | 403 | 404 | 411 | 413 | 415 | 500;
      body: { error: string };
    }
  | { status: 499; body: null };
