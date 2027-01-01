import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";

const LISTS = {
  products: "products-title",
  "price-lists": "price-lists-title",
} as const;

export function BackToList({ list }: { list: keyof typeof LISTS }) {
  const t = useTranslations("catalog");
  return (
    <Link
      href={`/catalog/${list}`}
      className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t(LISTS[list])}
    </Link>
  );
}
