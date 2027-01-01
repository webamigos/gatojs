import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import type { ProductDetails } from "../contracts/catalog.types";

export function ProductDetailsView({ product }: { product: ProductDetails }) {
  const t = useTranslations("catalog");
  const { unit, taxRate, description, variants } = product;
  const active = variants.filter(({ isArchived }) => !isArchived);
  const codes = active.map(({ code, name }) =>
    name === null ? code : `${code} · ${name}`,
  );
  const areNamed = active.some(({ name }) => name !== null);
  const rows = [
    [areNamed ? t("section-variants") : t("field-code"), codes.join("\n")],
    [t("field-unit"), unit.name],
    [t("field-tax-rate"), taxRate.name],
    [t("field-description"), description],
  ] as const;
  return (
    <Card>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-line wrap-anywhere">
                {value ?? t("not-given")}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
