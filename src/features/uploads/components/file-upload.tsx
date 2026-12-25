"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { UploadResponse } from "../contracts/upload.types";
import { type RunningSend, sendFile, type SendResult } from "./send-file";
import { UploadProgress } from "./upload-progress";

interface FileUploadProps {
  purpose: string;
  accept?: string;
  onUploaded: (upload: UploadResponse) => void;
}

// WHY: Node and common proxies end a request after 300 seconds; the browser
// then often sees a closed connection or a proxy's 502 or 504, not the 408.
const TOO_SLOW_AFTER_MS = 295_000;

const PROXY_FAILURE_STATUSES: readonly number[] = [502, 504];

const ERROR_KEY_BY_STATUS: Record<number, string> = {
  408: "error-too-slow",
  413: "error-too-large",
  415: "error-unsupported-type",
};

type FinishedSend = Exclude<SendResult, { type: "cancelled" }>;

function wasCutOffByTimeLimit(result: FinishedSend): boolean {
  const cutOff =
    result.type === "disconnected" ||
    PROXY_FAILURE_STATUSES.includes(result.status);
  return cutOff && result.afterMs >= TOO_SLOW_AFTER_MS;
}

function errorKeyFor(result: FinishedSend): string {
  if (wasCutOffByTimeLimit(result)) {
    return "error-too-slow";
  }
  return result.type === "answered"
    ? (ERROR_KEY_BY_STATUS[result.status] ?? "error-generic")
    : "error-generic";
}

function createdUpload(result: SendResult): UploadResponse | null {
  return result.type === "answered" && result.status === 201
    ? (result.body as UploadResponse | null)
    : null;
}

export function FileUpload({ purpose, accept, onUploaded }: FileUploadProps) {
  const t = useTranslations("uploads");
  const { requestConfirmation, dialog } = useServiceModeAction();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<UploadResponse | null>(null);
  const [sending, setSending] = useState<{
    fileName: string;
    percent: number;
  } | null>(null);
  const [isUploaded, setIsUploaded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<RunningSend | null>(null);

  useEffect(() => () => running.current?.cancel(), []);

  async function upload(file: File) {
    const confirmation = await requestConfirmation();
    if (confirmation === null) {
      return;
    }
    const showProgress = (percent: number) =>
      setSending({ fileName: file.name, percent });
    setErrorKey(null);
    setIsUploaded(false);
    showProgress(0);
    running.current = sendFile({
      file,
      purpose,
      confirmation,
      onProgress: showProgress,
    });
    const result = await running.current.result;
    // WHY: a disabled input cannot take the focus, so it is enabled first.
    flushSync(() => setSending(null));
    input.current?.focus();
    if (result.type === "cancelled") {
      return;
    }
    const created = createdUpload(result);
    setPreview(created);
    if (created) {
      setIsUploaded(true);
      onUploaded(created);
    } else {
      setErrorKey(errorKeyFor(result));
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept={accept}
        disabled={sending !== null}
        aria-label={t("file-label")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            void upload(file);
          }
        }}
      />
      {sending ? (
        <UploadProgress
          {...sending}
          onCancel={() => running.current?.cancel()}
        />
      ) : null}
      <p role="status" className="sr-only">
        {isUploaded ? t("uploaded") : null}
      </p>
      {errorKey ? (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey)}
        </p>
      ) : null}
      {preview?.mimeType.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview.url} alt={preview.fileName} className="max-h-40" />
      ) : null}
      {dialog}
    </div>
  );
}
