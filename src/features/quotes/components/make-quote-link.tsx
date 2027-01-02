import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link } from "@/i18n/routing";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { can } from "@/shared/lib/auth/permissions";

interface MakeQuoteLinkProps {
  companyId: string | null;
  personId: string | null;
}

export default async function MakeQuoteLink({
  companyId,
  personId,
}: MakeQuoteLinkProps) {
  if (!can(await getOrgContext(), "quotes.edit")) {
    return null;
  }
  const t = await getTranslations("quotes");
  const customer = new URLSearchParams({
    ...(companyId !== null && { companyId }),
    ...(personId !== null && { personId }),
  });
  return (
    <Link
      href={`/quotes/new?${customer.toString()}`}
      className={buttonVariants()}
    >
      {t("make-quote")}
    </Link>
  );
}
