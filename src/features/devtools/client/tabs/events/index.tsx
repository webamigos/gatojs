import { useTranslations } from "next-intl";
import type {
  DevtoolsEntry,
  EventEntryData,
} from "@/shared/lib/devtools/kinds";
import { eventRow, eventSubscribers } from "../../../contracts/views/events";
import { EntryBrowser } from "../entry-browser";
import { useViewMessage } from "../use-view-message";

function EventDetails({ entry }: { entry: DevtoolsEntry }) {
  const t = useTranslations("events");
  const { rejected } = entry.data as EventEntryData;
  const subscribers = eventSubscribers(entry);
  return (
    <div className="flex flex-col gap-3 text-xs">
      <p className="font-mono text-sm font-medium text-foreground">
        {eventRow(entry).title}
      </p>
      {rejected === null ? null : (
        <p className="text-warning">{t(`rejected.${rejected}`)}</p>
      )}
      {subscribers.length === 0 ? null : (
        <div>
          <p className="mb-1 font-medium text-muted-foreground">
            {t("subscribersHeading")}
          </p>
          <ul className="flex flex-col gap-1.5">
            {subscribers.map((subscriber) => (
              <li key={subscriber.id} className="flex flex-col gap-0.5">
                <span className="flex items-center justify-between gap-2 font-mono">
                  <span>{subscriber.id}</span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span>{subscriber.module}</span>
                    {subscriber.outcome === "queued" ? (
                      <span>{t("queued")}</span>
                    ) : null}
                    <span className="tabular-nums">
                      {subscriber.durationLabel}
                    </span>
                  </span>
                </span>
                {subscriber.job === null ? null : (
                  <span className="font-mono text-muted-foreground">
                    {subscriber.job}
                  </span>
                )}
                {subscriber.error === null ? null : (
                  <span className="text-destructive">{subscriber.error}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function EventsTab() {
  const t = useTranslations("events.empty");
  const message = useViewMessage();
  return (
    <EntryBrowser
      kind="event"
      emptyTitle={t("title")}
      emptyHint={t("hint")}
      describeRow={(entry) => {
        const row = eventRow(entry);
        return {
          title: row.title,
          badge: row.badge,
          subtitle: message(row.subtitle),
          trailing: null,
        };
      }}
      renderDetails={(entry) => <EventDetails entry={entry} />}
    />
  );
}
