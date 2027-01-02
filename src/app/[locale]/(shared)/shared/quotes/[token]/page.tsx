import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { CustomerQuoteView } from "@/features/quotes/components/customer-quote-view";
import { QUOTE_TARGET } from "@/features/quotes/contracts/shared-quote";
import { customerQuote } from "@/features/quotes/services/customer-quote";
import { OpeningBeacon } from "@/features/share-links/components/opening-beacon";
import { withShareLink } from "@/features/share-links/services/with-share-link";

interface SharedQuotePageProps {
  params: Promise<{ locale: string; token: string }>;
}

export default async function SharedQuotePage({
  params,
}: SharedQuotePageProps) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const answer = await withShareLink(
    { token, target: QUOTE_TARGET },
    ({ organizationId, targetId }) =>
      customerQuote({ organizationId, versionId: targetId }),
  );
  if (answer.status !== "open" || answer.value === null) {
    notFound();
  }
  return (
    <>
      <CustomerQuoteView quote={answer.value} />
      <OpeningBeacon token={token} target={QUOTE_TARGET} />
    </>
  );
}
