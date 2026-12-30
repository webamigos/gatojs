"use client";

import { type DragEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button-variants";
import { Input } from "@/components/ui/input";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import { cn } from "@/shared/lib/utils";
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
  413: "error-too-large",
  415: "error-unsupported-type",
};

const ERROR_KEY_BY_ROUTE_CODE: ReadonlyMap<unknown, string> = new Map([
  ["empty", "errors.empty"],
  ["invalid_image", "errors.invalid-image"],
  ["invalid_input", "errors.invalid-input"],
  ["unknown_purpose", "errors.unknown-purpose"],
  ["too_large", "errors.too-large"],
  ["unsupported_type", "errors.unsupported-type"],
  ["resize_unavailable", "errors.resize-unavailable"],
  ["storage_failed", "errors.storage-failed"],
]);

type Activity =
  { type: "sending"; fileName: string; percent: number } | { type: "saving" };

type FinishedSend = Exclude<SendResult, { type: "cancelled" }>;

function wasStoppedByTimeLimit(result: FinishedSend): boolean {
  if (result.type === "answered" && result.status === 408) {
    return true;
  }
  const cutOff =
    result.type === "disconnected" ||
    PROXY_FAILURE_STATUSES.includes(result.status);
  return cutOff && result.afterMs >= TOO_SLOW_AFTER_MS;
}

function routeCodeOf(body: unknown): unknown {
  return (body as { error?: unknown } | null)?.error;
}

function errorKeyFor(result: FinishedSend, allowedTypes: string): string {
  if (wasStoppedByTimeLimit(result)) {
    return "error-too-slow";
  }
  if (result.type === "disconnected") {
    return "error-generic";
  }
  const code = routeCodeOf(result.body);
  if (code === "unsupported_type" && allowedTypes) {
    return "error-not-allowed-type";
  }
  return (
    ERROR_KEY_BY_ROUTE_CODE.get(code) ??
    ERROR_KEY_BY_STATUS[result.status] ??
    "error-generic"
  );
}

function listTypes(accept = ""): string {
  return accept
    .split(",")
    .map((type) => type.trim())
    .filter(Boolean)
    .join(", ");
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof (value as PromiseLike<unknown> | null | undefined)?.then ===
    "function"
  );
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
  const allowedTypes = listTypes(accept);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<UploadResponse | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const component = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<RunningSend | null>(null);

  useEffect(() => () => running.current?.cancel(), []);

  async function isUsedByCaller(
    created: UploadResponse,
    options: UploadedOptions,
  ): Promise<boolean> {
    try {
      const answer = onUploaded(created, options);
      if (isPromiseLike(answer)) {
        setActivity({ type: "saving" });
        return (await answer) !== false;
      }
      return answer !== false;
    } catch {
      // WHY: a caller that fails shows its own error; for the field it only
      // means that the file was not used.
      return false;
    }
  }

  async function upload(file: File) {
    const confirmation = await requestConfirmation();
    if (confirmation === null) {
      return;
    }
    const showProgress = (percent: number) =>
      setActivity({ type: "sending", fileName: file.name, percent });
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
    const isUsed =
      created !== null && (await isUsedByCaller(created, { confirmation }));
    const takesFocus = isFocusHereOrNowhere(component.current);
    // WHY: a disabled input cannot take the focus, so it is enabled first.
    flushSync(() => {
      setActivity(null);
      if (result.type !== "cancelled") {
        setUploaded(isUsed ? created : null);
        setErrorKey(created ? null : errorKeyFor(result, allowedTypes));
      }
    });
    if (takesFocus) {
      input.current?.focus();
    }
  }

  function refuseDropBesideInput(event: DragEvent) {
    if (event.target !== input.current) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "none";
    }
  }

  function statusText(): string | null {
    if (activity) {
      return activity.type === "saving" ? t("saving") : null;
    }
    return uploaded && t("uploaded", { name: uploaded.fileName });
  }

  return (
    <div
      ref={component}
      className="flex flex-col gap-2"
      onDragOver={refuseDropBesideInput}
      onDrop={refuseDropBesideInput}
    >
      <div className="relative w-fit">
        <Input
          ref={input}
          type="file"
          accept={accept}
          disabled={activity !== null}
          aria-label={t("file-label")}
          // WHY: without a title the browser shows its own "No file chosen" on hover.
          title=""
          className="peer absolute inset-0 h-full cursor-pointer opacity-0 file:cursor-pointer disabled:opacity-0"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              void upload(file);
            }
          }}
        />
        <span
          aria-hidden="true"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "peer-hover:bg-surface-2 peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:opacity-50 dark:peer-hover:bg-input/50",
          )}
        >
          {t("file-label")}
        </span>
      </div>
      {activity?.type === "sending" ? (
        <UploadProgress
          fileName={activity.fileName}
          percent={activity.percent}
          onCancel={() => running.current?.cancel()}
        />
      ) : null}
      <p
        role="status"
        className="text-sm wrap-anywhere text-muted-foreground empty:sr-only"
      >
        {statusText()}
      </p>
      {errorKey ? (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey, { types: allowedTypes })}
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
