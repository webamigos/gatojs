import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link } from "@/i18n/routing";
import { homePath } from "@/shared/lib/app/home-path";
import { cn } from "@/shared/lib/utils";

export function GoToAppLink() {
  const t = useTranslations("mcp");
  return (
    <Link
      href={homePath()}
      className={cn(buttonVariants({ variant: "outline" }))}
    >
      {t("go-to-app")}
    </Link>
  );
}
