import { Script } from "node:vm";
import { pascalCase } from "../names.js";

const PRINT_WIDTH = 80;
const LOCALE = "locale";
const PARAMS = "params";
const TRANSLATE = "t";
const ROWS = "rows";
const PAGE_LOCALS = [LOCALE, PARAMS, TRANSLATE, ROWS];

function isDeclarable(name: string): boolean {
  try {
    // WHY: the parser knows every reserved word, strict-mode and async ones included.
    new Script(`"use strict"; async () => { let ${name}; };`);
    return true;
  } catch {
    return false;
  }
}

export function safeLocalName(
  name: string,
  fallback: string,
  segments: readonly string[],
): string {
  const taken = [...PAGE_LOCALS, ...segments.map(paramName)];
  return isDeclarable(name) && !taken.includes(name) ? name : fallback;
}

function fitsOnLine(line: string): boolean {
  return line.length <= PRINT_WIDTH;
}

function statement(callee: string, argument: string): string {
  const line = `  ${callee}(${argument});`;
  return fitsOnLine(line) ? line : `  ${callee}(\n    ${argument},\n  );`;
}

function signature(component: string): string {
  const line = `export default async function ${component}({ ${PARAMS} }: ${component}Props) {`;
  return fitsOnLine(line)
    ? line
    : `export default async function ${component}({\n  ${PARAMS},\n}: ${component}Props) {`;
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
    return `  const ${ROWS} = await ${query.exportName}();\n`;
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
    return `      ${paragraph(`{${TRANSLATE}("empty")}`)}`;
  }
  const item = query.itemName;
  if (query.kind === "get") {
    return `      ${paragraph(`{${item}.id}`)}`;
  }
  return `      {${ROWS}.length === 0 ? (
        ${paragraph(`{${TRANSLATE}("empty")}`)}
      ) : (
        <ul className="space-y-1 text-sm">
          {${ROWS}.map((${item}) => (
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
  const propsParams = [LOCALE, ...params]
    .map((name) => `${name}: string`)
    .join("; ");
  const destructured =
    input.query?.kind === "get" ? `${LOCALE}, ${lastParam}` : LOCALE;
  return `import { getTranslations, setRequestLocale } from "next-intl/server";
${queryImports(input.feature, input.query)}import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface ${component}Props {
  params: Promise<{ ${propsParams} }>;
}

${signature(component)}
  const { ${destructured} } = await ${PARAMS};
  setRequestLocale(${LOCALE});
${statement("await requireModuleAccess", feature)}
${statement(`const ${TRANSLATE} = await getTranslations`, feature)}
${queryStatements(input.query, lastParam)}
  return (
    <div className="space-y-4">
      <PageHeader title={${TRANSLATE}("${input.titleKey}")} />
${pageBody(input.query)}
    </div>
  );
}
`;
}
