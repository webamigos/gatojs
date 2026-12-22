"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";
import type {
  WebhookAttemptRow,
  WebhookDeliveryDetails,
} from "../contracts/webhook.types";
import { LabeledValue } from "./labeled-value";
import { deliveryErrorKey, NO_VALUE } from "./webhook-labels";

function Attempt({ attempt }: { attempt: WebhookAttemptRow }) {
  const t = useTranslations("webhooks");
  const locale = useLocale();
  const timeZone = useTimezone();
  const { number, startedAt, durationMs, statusCode, error, responseSnippet } =
    attempt;

  return (
    <li className="space-y-3 rounded-lg border bg-card p-3">
      <h3 className="text-sm font-medium">{`${t("column-attempt")} ${number}`}</h3>
      <dl className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <LabeledValue label={t("column-time")}>
            {formatDateTime(startedAt, {
              timeZone,
              locale,
              style: "dateTimeWithSeconds",
            })}
          </LabeledValue>
        </div>
        <LabeledValue label={t("column-status-code")}>
          {statusCode ?? NO_VALUE}
        </LabeledValue>
        <LabeledValue label={t("column-duration")}>
          {durationMs === null
            ? NO_VALUE
            : t("duration-ms", { value: String(durationMs) })}
        </LabeledValue>
        {error !== null && (
          <div className="col-span-2">
            <LabeledValue label={t("column-error")}>
              {t(deliveryErrorKey(error))}
            </LabeledValue>
          </div>
        )}
        {responseSnippet && (
          <div className="col-span-2">
            <LabeledValue label={t("column-response")}>
              <pre
                role="group"
                aria-label={t("column-response")}
                tabIndex={0}
                className="max-h-48 overflow-y-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50 rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere"
              >
                {responseSnippet}
              </pre>
            </LabeledValue>
          </div>
        )}
      </dl>
    </li>
  );
}

export function DeliveryAttempts({
  delivery: { attemptLog, lastError },
}: {
  delivery: WebhookDeliveryDetails;
}) {
  const t = useTranslations("webhooks");

  if (attemptLog.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(lastError === null ? "attempts-empty" : deliveryErrorKey(lastError))}
      </p>
    );
  }
  return (
    <ol className="space-y-3">
      {[...attemptLog].reverse().map((attempt) => (
        <Attempt
          key={`${attempt.number}-${attempt.startedAt.getTime()}`}
          attempt={attempt}
        />
      ))}
    </ol>
  );
}
