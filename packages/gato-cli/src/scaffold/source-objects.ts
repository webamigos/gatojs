import {
  type CodePart,
  splitUntilClosed,
  withoutComments,
  withoutText,
} from "./source-text.js";

export type SourceRange = { start: number; end: number };

export type SourceList = {
  opening: number;
  closing: number;
  items: SourceRange[];
  endsWithComma: boolean;
};

export type SourceProperty = SourceRange & {
  name: string | null;
  label: string;
  value: SourceRange;
};

export type SourceObject = SourceList & { properties: SourceProperty[] };

export type StringList = {
  closing: number;
  items: { text: string; value: string }[];
};

const TYPE_SUFFIX = /^(?:\s+(?:as|satisfies)\s[\s\S]*)?$/;
const STRING_LITERAL = /^(?:"([^"\\\n]*)"|'([^'\\\n]*)')$/;
const PROPERTY_KEY = /^("+|[\w$]+)\s*:\s*/;
const SHORTHAND_OR_METHOD = /^(?:async\s+)?([\w$]+)\s*(?:\(|$)/;

function trimmedRange({ start, text }: CodePart): SourceRange {
  const trimmedStart = start + text.length - text.trimStart().length;
  return { start: trimmedStart, end: trimmedStart + text.trim().length };
}

function readList(source: string, opening: number): SourceList | null {
  const list = splitUntilClosed(withoutText(source), opening + 1, {
    separator: ",",
    opening: "([{",
    closing: ")]}",
  });
  if (list === null) {
    return null;
  }
  const visible = withoutComments(source);
  const ranges = list.parts.map(({ start, text }) =>
    trimmedRange({ start, text: visible.slice(start, start + text.length) }),
  );
  const last = ranges[ranges.length - 1];
  const hasLastItem = last.end > last.start;
  return {
    opening,
    closing: list.end,
    items: hasLastItem ? ranges : ranges.slice(0, -1),
    endsWithComma: !hasLastItem && ranges.length > 1,
  };
}

function stringValue(text: string): string | null {
  const literal = STRING_LITERAL.exec(text);
  return literal === null ? null : (literal[1] ?? literal[2]);
}

function readProperty(source: string, range: SourceRange): SourceProperty {
  const { start, end } = range;
  const code = withoutText(source).slice(start, end);
  const key = PROPERTY_KEY.exec(code);
  if (key === null) {
    const name = SHORTHAND_OR_METHOD.exec(code)?.[1] ?? null;
    return { ...range, name, label: name ?? "", value: range };
  }
  const label = source.slice(start, start + key[1].length);
  return {
    ...range,
    name: key[1].startsWith('"') ? stringValue(label) : label,
    label,
    value: { start: start + key[0].length, end },
  };
}

function readObject(source: string, opening: number): SourceObject | null {
  const list = readList(source, opening);
  return list === null
    ? null
    : {
        ...list,
        properties: list.items.map((item) => readProperty(source, item)),
      };
}

function hasOnlyTypeAfter(
  source: string,
  value: SourceRange,
  closing: number,
): boolean {
  return TYPE_SUFFIX.test(
    withoutComments(source).slice(closing + 1, value.end),
  );
}

// WHY: `opening` ends with the bracket of the object and is searched in code, never in a comment or a text.
export function objectsOpenedBy(
  source: string,
  opening: RegExp,
): SourceObject[] {
  return [...withoutText(source).matchAll(opening)].flatMap(
    ({ index, 0: found }) => readObject(source, index + found.length - 1) ?? [],
  );
}

export function objectValue(
  source: string,
  { value }: SourceProperty,
): SourceObject | null {
  const object =
    source[value.start] === "{" ? readObject(source, value.start) : null;
  return object !== null && hasOnlyTypeAfter(source, value, object.closing)
    ? object
    : null;
}

export function stringList(
  source: string,
  { value }: SourceProperty,
): StringList | null {
  const list =
    source[value.start] === "[" ? readList(source, value.start) : null;
  if (list === null || !hasOnlyTypeAfter(source, value, list.closing)) {
    return null;
  }
  const items = list.items.flatMap(({ start, end }) => {
    const text = source.slice(start, end);
    const item = stringValue(text);
    return item === null ? [] : [{ text, value: item }];
  });
  return items.length === list.items.length
    ? { closing: list.closing, items }
    : null;
}

export function propertyNamed(
  { properties }: SourceObject,
  name: string,
): SourceProperty | undefined {
  return properties.find((property) => property.name === name);
}

export function hasUnnamedProperty({ properties }: SourceObject): boolean {
  return properties.some(({ name }) => name === null);
}

export function replaceRange(
  source: string,
  { start, end }: SourceRange,
  text: string,
): string {
  return `${source.slice(0, start)}${text}${source.slice(end)}`;
}

// WHY: only real spaces before a token prove that nothing else, such as the end of a comment, shares its line.
export function lineStartBefore(
  source: string,
  index: number,
  indent: string,
): number | null {
  const start = source.lastIndexOf("\n", index - 1) + 1;
  return source.slice(start, index) === indent ? start : null;
}

export function insertBeforeClosing(
  source: string,
  { closing, items, endsWithComma }: SourceList,
  indent: string,
  text: string,
): string | null {
  const at = lineStartBefore(source, closing, indent);
  return at !== null && (endsWithComma || items.length === 0)
    ? replaceRange(source, { start: at, end: at }, text)
    : null;
}
