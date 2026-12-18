import { pascalCase } from "../names.js";

const PRINT_WIDTH = 80;

export function pageComponentName(segments: readonly string[]): string {
  return `${segments.map(pascalCase).join("")}Page`;
}

function statement(callee: string, argument: string): string {
  const line = `  ${callee}(${argument});`;
  return line.length <= PRINT_WIDTH
    ? line
    : `  ${callee}(\n    ${argument},\n  );`;
}

function signature(component: string): string {
  const line = `export default async function ${component}({ params }: ${component}Props) {`;
  return line.length <= PRINT_WIDTH
    ? line
    : `export default async function ${component}({\n  params,\n}: ${component}Props) {`;
}

export function pageTemplate(input: {
  feature: string;
  segments: string[];
  titleKey: string;
  query: null | { kind: "list" | "get"; exportName: string; fileName: string };
}): string {
  const component = pageComponentName(input.segments);
  const feature = JSON.stringify(input.feature);
  return `import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface ${component}Props {
  params: Promise<{ locale: string }>;
}

${signature(component)}
  const { locale } = await params;
  setRequestLocale(locale);
${statement("await requireModuleAccess", feature)}
${statement("const t = await getTranslations", feature)}

  return (
    <div className="space-y-4">
      <PageHeader title={t("${input.titleKey}")} />
      <p className="text-sm text-muted-foreground">{t("empty")}</p>
    </div>
  );
}
`;
}
