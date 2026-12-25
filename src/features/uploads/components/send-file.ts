import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";

export interface FileToSend {
  file: File;
  purpose: string;
  confirmation: ServiceModeConfirmation | undefined;
  onProgress: (percent: number) => void;
}

export type SendResult =
  | { type: "answered"; status: number; body: unknown; afterMs: number }
  | { type: "disconnected"; afterMs: number }
  | { type: "cancelled" };

export interface RunningSend {
  result: Promise<SendResult>;
  cancel: () => void;
}

function percentSent(loaded: number, total: number): number {
  return total === 0 ? 0 : Math.floor((loaded * 100) / total);
}

export function sendFile({
  file,
  purpose,
  confirmation,
  onProgress,
}: FileToSend): RunningSend {
  const request = new XMLHttpRequest();
  const startedAt = performance.now();
  const elapsedMs = () => performance.now() - startedAt;
  const result = new Promise<SendResult>((resolve) => {
    request.upload.onprogress = ({ loaded, total }) =>
      onProgress(percentSent(loaded, total));
    request.onload = () =>
      resolve({
        type: "answered",
        status: request.status,
        body: request.response,
        afterMs: elapsedMs(),
      });
    request.onerror = () =>
      resolve({
        type: "disconnected",
        afterMs: elapsedMs(),
      });
    request.onabort = () => resolve({ type: "cancelled" });
  });
  request.open(
    "POST",
    `/api/uploads/raw?purpose=${encodeURIComponent(purpose)}`,
  );
  request.responseType = "json";
  request.setRequestHeader("content-type", "application/octet-stream");
  request.setRequestHeader("x-file-name", encodeURIComponent(file.name));
  if (confirmation) {
    request.setRequestHeader(
      "x-service-mode-confirmation",
      JSON.stringify(confirmation),
    );
  }
  request.send(file);
  return { result, cancel: () => request.abort() };
}
