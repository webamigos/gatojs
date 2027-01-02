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
}: MakeQuoteLinkProps): Promise<null> {
  throw new Error("not implemented");
}
