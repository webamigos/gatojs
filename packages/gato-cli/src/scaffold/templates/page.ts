import { pascalCase } from "../names.js";

const PRINT_WIDTH = 80;

function fitsOnLine(line: string): boolean {
  return line.length <= PRINT_WIDTH;
}

function statement(callee: string, argument: string): string {
  const line = `  ${callee}(${argument});`;
  return fitsOnLine(line) ? line : `  ${callee}(\n    ${argument},\n  );`;
}

function signature(component: string): string {
  const line = `export default async function ${component}({ params }: ${component}Props) {`;
  return fitsOnLine(line)
    ? line
    : `export default async function ${component}({\n  params,\n}: ${component}Props) {`;
}

const PARAM_SEGMENT = /^\[(.+)\]$/;

function paramName(segment: string): string | null {
  return PARAM_SEGMENT.exec(segment)?.[1] ?? null;
}

function segmentWords(segment: string): string {
  const param = paramName(segment);
  return param === null ? pascalCase(segment) : `By${pascalCase(param)}`;
}

export function pageComponentName(segments: string[]): string {
  return `${segments.map(segmentWords).join("")}Page`;
}

export function pageHeadingKey(segments: string[]): string {
  return `page-${segments.map((segment) => paramName(segment) ?? segment).join("-")}`;
}

type PageQuery = {
  kind: "list" | "get";
  exportName: string;
  fileName: string;
  itemName: string;
};

function queryImports(feature: string, query: PageQuery | null): string {
  if (query === null) {
    return "";
  }
  const queryImport = `import { ${query.exportName} } from "@/features/${feature}/services/queries/${query.fileName}";\n`;
  return query.kind === "get"
    ? `import { notFound } from "next/navigation";\n${queryImport}`
    : queryImport;
}

function queryStatements(
  query: PageQuery | null,
  lastParam: string | undefined,
): string {
  if (query === null) {
    return "";
  }
  if (query.kind === "list") {
    return `  const rows = await ${query.exportName}();\n`;
  }
  return `  const ${query.itemName} = await ${query.exportName}(${lastParam});
  if (${query.itemName} === null) {
    notFound();
  }
`;
}

function pageBody(query: PageQuery | null): string {
  const paragraph = (content: string) =>
    `<p className="text-sm text-muted-foreground">${content}</p>`;
  if (query === null) {
    return `      ${paragraph('{t("empty")}')}`;
  }
  const item = query.itemName;
  if (query.kind === "get") {
    return `      ${paragraph(`{${item}.id}`)}`;
  }
  return `      {rows.length === 0 ? (
        ${paragraph('{t("empty")}')}
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map((${item}) => (
            <li key={${item}.id}>{${item}.id}</li>
          ))}
        </ul>
      )}`;
}

export function pageTemplate(input: {
  feature: string;
  segments: string[];
  titleKey: string;
  query: PageQuery | null;
}): string {
  const component = pageComponentName(input.segments);
  const feature = JSON.stringify(input.feature);
  const params = input.segments.map(paramName).filter((name) => name !== null);
  const lastParam = params.at(-1);
  const propsParams = ["locale", ...params]
    .map((name) => `${name}: string`)
    .join("; ");
  const destructured =
    input.query?.kind === "get" ? `locale, ${lastParam}` : "locale";
  return `import { getTranslations, setRequestLocale } from "next-intl/server";
${queryImports(input.feature, input.query)}import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface ${component}Props {
  params: Promise<{ ${propsParams} }>;
}

${signature(component)}
  const { ${destructured} } = await params;
  setRequestLocale(locale);
${statement("await requireModuleAccess", feature)}
${statement("const t = await getTranslations", feature)}
${queryStatements(input.query, lastParam)}
  return (
    <div className="space-y-4">
      <PageHeader title={t("${input.titleKey}")} />
${pageBody(input.query)}
    </div>
  );
}
`;
}
