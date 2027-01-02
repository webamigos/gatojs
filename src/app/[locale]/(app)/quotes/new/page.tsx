import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToQuotes } from "@/features/quotes/components/back-to-quotes";
import { QuoteForm } from "@/features/quotes/components/quote-form";
import { getFormChoicesQuery } from "@/features/quotes/services/queries/get-form-choices-query";
import { listSalespeopleQuery } from "@/features/quotes/services/queries/list-salespeople-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewQuotePageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewQuotePage({ params }: NewQuotePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("quotes.edit");
  const [t, choices, owners] = await Promise.all([
    getTranslations("quotes"),
    getFormChoicesQuery(),
    listSalespeopleQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToQuotes />
        <PageHeader title={t("quote-new")} />
      </div>
      <QuoteForm choices={choices} owners={owners} />
    </div>
  );
}
