import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BackToQuotes } from "@/features/quotes/components/back-to-quotes";
import { QuoteForm } from "@/features/quotes/components/quote-form";
import { getFormChoicesQuery } from "@/features/quotes/services/queries/get-form-choices-query";
import { getQuoteQuery } from "@/features/quotes/services/queries/get-quote-query";
import { listSalespeopleQuery } from "@/features/quotes/services/queries/list-salespeople-query";
import { redirect } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface EditQuotePageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function EditQuotePage({ params }: EditQuotePageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requirePermission("quotes.edit");
  const [t, quote, choices, owners] = await Promise.all([
    getTranslations("quotes"),
    getQuoteQuery(id),
    getFormChoicesQuery(),
    listSalespeopleQuery(),
  ]);
  if (quote === null) {
    notFound();
  }
  if (quote.archivedAt !== null || quote.current.status !== "draft") {
    redirect({ href: `/quotes/${id}`, locale });
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToQuotes />
        <PageHeader title={t("quote-edit", { number: quote.number })} />
      </div>
      <QuoteForm quote={quote} choices={choices} owners={owners} />
    </div>
  );
}
