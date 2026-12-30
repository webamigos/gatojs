"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import type { UploadResponse } from "../contracts/upload.types";
import { type RunningSend, sendFile, type SendResult } from "./send-file";
import { UploadProgress } from "./upload-progress";

export interface UploadedOptions {
  confirmation: ServiceModeConfirmation | undefined;
}

interface FileUploadProps {
  purpose: string;
  accept?: string;
  onUploaded: (upload: UploadResponse, options: UploadedOptions) => unknown;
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

function isFocusHereOrNowhere(component: HTMLElement | null): boolean {
  const focused = document.activeElement;
  return focused === document.body || !!component?.contains(focused);
}

export function FileUpload({ purpose, accept, onUploaded }: FileUploadProps) {
  const t = useTranslations("uploads");
  const { requestConfirmation, dialog } = useServiceModeAction();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<UploadResponse | null>(null);
  const [sending, setSending] = useState<{
    fileName: string;
    percent: number;
  } | null>(null);
  const component = useRef<HTMLDivElement>(null);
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
    showProgress(0);
    running.current = sendFile({
      file,
      purpose,
      confirmation,
      onProgress: showProgress,
    });
    const result = await running.current.result;
    const created = createdUpload(result);
    const takesFocus = isFocusHereOrNowhere(component.current);
    // WHY: a disabled input cannot take the focus, so it is enabled first.
    flushSync(() => {
      setSending(null);
      if (result.type !== "cancelled") {
        setUploaded(created);
        setErrorKey(created ? null : errorKeyFor(result));
      }
    });
    if (takesFocus) {
      input.current?.focus();
    }
    if (created) {
      onUploaded(created, { confirmation: undefined });
    }
  }

  const isFinished = uploaded !== null && !sending;

  return (
    <div ref={component} className="flex flex-col gap-2">
      <Input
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
      <p
        role="status"
        className="text-sm wrap-anywhere text-muted-foreground empty:sr-only"
      >
        {isFinished ? t("uploaded", { name: uploaded.fileName }) : null}
      </p>
      {errorKey ? (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey)}
        </p>
      ) : null}
      {uploaded?.mimeType.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={uploaded.url}
          alt={uploaded.fileName}
          className="max-h-40 max-w-full self-start"
        />
      ) : null}
      {dialog}
    </div>
  );
}
