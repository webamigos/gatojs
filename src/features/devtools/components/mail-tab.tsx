"use client";

import { useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { DevtoolsTabProps } from "../contracts/devtools-tabs";
import {
  isCutHtml,
  mailListItems,
  type MailRow,
} from "../contracts/views/mail";

function TooLongNotice(): ReactNode {
  const t = useTranslations("devtools");
  return <p className="text-xs text-muted-foreground">{t("mail.too-long")}</p>;
}

function MailPreview({ row }: { row: MailRow }): ReactNode {
  const t = useTranslations("devtools");
  if (row.sensitive) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("mail.content-hidden")}
      </p>
    );
  }
  if (row.html === null) {
    return null;
  }
  if (isCutHtml(row.html)) {
    return <TooLongNotice />;
  }
  return (
    <iframe
      title={t("mail.preview")}
      sandbox=""
      srcDoc={row.html}
      className="h-64 w-full rounded border border-border bg-white"
    />
  );
}

function MailRowView({ row }: { row: MailRow }): ReactNode {
  const t = useTranslations("devtools");
  return (
    <li className="space-y-1.5 rounded-lg border border-border bg-card p-2 text-card-foreground">
      <p className="text-sm font-medium">{row.subject}</p>
      <p className="text-xs text-muted-foreground">
        {row.to} · {row.templateId ?? t("mail.no-template")} · {row.delivery}
        {row.transport === null ? "" : ` · ${row.transport}`}
        {row.organizationId === null ? "" : ` · ${row.organizationId}`}
      </p>
      {row.error === null ? null : (
        <p role="alert" className="text-xs text-destructive">
          {row.error}
        </p>
      )}
      {row.attachments.length === 0 ? null : (
        <p className="text-xs text-muted-foreground">
          {t("mail.attachments")}:{" "}
          {row.attachments.map((file) => file.filename).join(", ")}
        </p>
      )}
      <MailPreview row={row} />
    </li>
  );
}

export default function MailTab({ entries }: DevtoolsTabProps): ReactNode {
  const t = useTranslations("devtools");
  const items = useMemo(() => mailListItems(entries), [entries]);

  if (items.length === 0) {
    return (
      <p className="p-2 text-xs text-muted-foreground">{t("mail.empty")}</p>
    );
  }
  return (
    <ul className="space-y-2 p-2">
      {items.map((item) =>
        item.kind === "mail" ? (
          <MailRowView key={item.seq} row={item.row} />
        ) : (
          <li
            key={item.seq}
            className="rounded-lg border border-border bg-card p-2 text-card-foreground"
          >
            <TooLongNotice />
          </li>
        ),
      )}
    </ul>
  );
}
