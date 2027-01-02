import { useTranslations } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/shared/lib/auth/permissions";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { formatDateTime } from "@/shared/lib/timezone";
import type { ShareLinkRow } from "../contracts/share-link.types";
import { findShareTarget } from "../registry";
import { listShareLinks } from "../services/queries/list-share-links-query";
import type { SharedRecord } from "../services/share-link-record";
import { CloseLinkButton } from "./close-link-button";

type FormatDate = (date: Date) => string;

function LinkRow({ link, format }: { link: ShareLinkRow; format: FormatDate }) {
  const t = useTranslations("share-links");
  const { id, state, createdAt, createdByName, openings, lastOpenedAt } = link;
  const date = format(createdAt);
  const made =
    createdByName === null
      ? t("made", { date })
      : t("made-by", { date, name: createdByName });
  const states = {
    active: t("works-until", { date: format(link.expiresAt) }),
    expired: t("ended", { date: format(link.expiresAt) }),
    revoked: t("closed-on", { date: format(link.revokedAt ?? createdAt) }),
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-3">
      <div className="min-w-0 space-y-1 text-sm wrap-anywhere">
        <p className="font-medium">{states[state]}</p>
        <p>
          {lastOpenedAt === null
            ? t("not-opened")
            : t("opened", { count: openings, date: format(lastOpenedAt) })}
        </p>
        <p className="text-muted-foreground">{made}</p>
      </div>
      {state === "active" && <CloseLinkButton id={id} link={made} />}
    </li>
  );
}

export async function ShareLinkList({ target, targetId }: SharedRecord) {
  if (!isModuleEnabled("share-links")) {
    return null;
  }
  const context = await requireModuleAccess("share-links");
  const { permission } = await findShareTarget(target);
  if (!can(context, permission)) {
    return null;
  }
  const links = await listShareLinks({ target, targetId });
  const t = await getTranslations("share-links");
  const locale = await getLocale();
  const format: FormatDate = (date) =>
    formatDateTime(date, { timeZone: context.timezone, locale });
  const titleId = `share-links-${targetId}`;
  return (
    <section aria-labelledby={titleId}>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 id={titleId}>{t("title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("none")}</p>
          ) : (
            <>
              <ul className="divide-y" aria-labelledby={titleId}>
                {links.map((link) => (
                  <LinkRow key={link.id} link={link} format={format} />
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">{t("mail-note")}</p>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
