import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { cn } from "@/shared/lib/utils";
import type { AuditLogTab } from "../contracts/account-audit-log.types";

const TABS = [
  { tab: "organization", href: "/audit-log", labelKey: "tab-organization" },
  {
    tab: "accounts",
    href: "/audit-log?tab=accounts",
    labelKey: "tab-accounts",
  },
] as const;

export function AuditLogTabs({ active }: { active: AuditLogTab }) {
  const t = useTranslations("audit-logs");
  return (
    <nav
      aria-label={t("title")}
      className="inline-flex h-8 w-fit max-w-full items-center overflow-x-auto rounded-lg bg-muted p-[3px]"
    >
      {TABS.map(({ tab, href, labelKey }) => (
        <Link
          key={tab}
          href={href}
          aria-current={tab === active ? "page" : undefined}
          className={cn(
            "inline-flex h-full items-center justify-center rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            tab === active
              ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
              : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
          )}
        >
          {t(labelKey)}
        </Link>
      ))}
    </nav>
  );
}
