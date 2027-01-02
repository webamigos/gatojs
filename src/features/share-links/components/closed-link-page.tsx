import { getTranslations } from "next-intl/server";
import { blockedAddressSeconds } from "../services/failed-openings";
import { visitorAddress } from "../services/visitor-address";

// WHY: notFound() takes no arguments, and Next.js may render this page before the page that calls
// it. So it asks about the limit itself, and the three reasons of a closed link look the same.
export async function ClosedLinkPage() {
  const t = await getTranslations("share-links");
  const seconds = await blockedAddressSeconds(await visitorAddress());
  return (
    <h1 className="text-lg font-medium text-balance">
      {seconds === null ? t("visitor-closed") : t("visitor-limited")}
    </h1>
  );
}
