import IntlMessageFormat from "intl-messageformat";

type MessageElement = ReturnType<IntlMessageFormat["getAst"]>[number];

const LITERAL_TYPE = 0;
const POUND_TYPE = 7;
const TAG_TYPE = 8;

type MessagePlaceholders = {
  arguments: Set<string>;
  tags: Set<string>;
};

export type MessagePlural = {
  argument: string;
  type: Intl.PluralRuleType;
  cases: string[];
};

function nestedElements(element: MessageElement): MessageElement[] {
  if ("options" in element) {
    return Object.values(element.options).flatMap((option) => option.value);
  }
  return "children" in element ? element.children : [];
}

function everyElement(elements: readonly MessageElement[]): MessageElement[] {
  return elements.flatMap((element) => [
    element,
    ...everyElement(nestedElements(element)),
  ]);
}

function collectPlaceholder(
  element: MessageElement,
  found: MessagePlaceholders,
): void {
  if (element.type === TAG_TYPE) {
    found.tags.add(element.value);
  } else if (
    element.type !== LITERAL_TYPE &&
    element.type !== POUND_TYPE &&
    "value" in element
  ) {
    found.arguments.add(element.value);
  }
}

function parse(message: string): MessageElement[] | null {
  try {
    return new IntlMessageFormat(message, "en").getAst();
  } catch (error) {
    if (error instanceof Error) {
      return null;
    }
    throw error;
  }
}

function placeholdersOf(message: string): MessagePlaceholders | null {
  const ast = parse(message);
  if (ast === null) {
    return null;
  }
  const found: MessagePlaceholders = { arguments: new Set(), tags: new Set() };
  for (const element of everyElement(ast)) {
    collectPlaceholder(element, found);
  }
  return found;
}

export function messageArguments(message: string): string[] | null {
  const found = placeholdersOf(message);
  return found === null ? null : [...found.arguments].sort();
}

export function messagePlaceholders(message: string): string[] | null {
  const found = placeholdersOf(message);
  if (found === null) {
    return null;
  }
  return [
    ...[...found.arguments].sort().map((name) => `{${name}}`),
    ...[...found.tags].sort().map((name) => `<${name}>`),
  ];
}

export function messagePlurals(message: string): MessagePlural[] | null {
  const ast = parse(message);
  if (ast === null) {
    return null;
  }
  return everyElement(ast).flatMap((element) =>
    "pluralType" in element
      ? [
          {
            argument: element.value,
            type: element.pluralType ?? "cardinal",
            cases: Object.keys(element.options),
          },
        ]
      : [],
  );
}
