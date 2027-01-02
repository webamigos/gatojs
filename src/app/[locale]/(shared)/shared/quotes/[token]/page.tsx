import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AnswerForm } from "@/features/quotes/components/answer-form";
import { CustomerQuoteView } from "@/features/quotes/components/customer-quote-view";
import { QUOTE_TARGET } from "@/features/quotes/contracts/shared-quote";
import { consentText } from "@/features/quotes/services/consent-text";
import { customerQuote } from "@/features/quotes/services/customer-quote";
import { OpeningBeacon } from "@/features/share-links/components/opening-beacon";
import { withShareLink } from "@/features/share-links/services/with-share-link";
import type { Locale } from "@/i18n/config";
import { prisma } from "@/shared/lib/prisma";

interface SharedQuotePageProps {
  params: Promise<{ locale: Locale; token: string }>;
}

export default async function SharedQuotePage({
  params,
}: SharedQuotePageProps) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const answer = await withShareLink(
    { token, target: QUOTE_TARGET },
    async ({ organizationId, targetId }) => {
      const [quote, consent] = await Promise.all([
        customerQuote({ organizationId, versionId: targetId }),
        consentText(prisma, { organizationId }, locale),
      ]);
      return quote && { quote, consent };
    },
  );
  if (answer.status !== "open" || answer.value === null) {
    notFound();
  }
  const { quote, consent } = answer.value;
  return (
    <>
      <CustomerQuoteView
        quote={quote}
        answerForm={<AnswerForm token={token} consentText={consent} />}
      />
      <OpeningBeacon token={token} target={QUOTE_TARGET} />
    </>
  );
}
