export interface EmailMessageFile {
  path: string;
  source: string;
  id: string;
}

export interface EmailSource {
  path: string;
  source: string;
}

const DEFINE_EMAIL_CALL = /\bdefineEmail(?:<[\s\S]*?>)?\(/;
const LITERAL_ID = /\bid:\s*["']([^"']+)["']/;

export function emailTemplates(files: EmailSource[]): {
  templates: (EmailSource & { id: string })[];
  withoutId: string[];
} {
  const templates: (EmailSource & { id: string })[] = [];
  const withoutId: string[] = [];
  for (const file of files) {
    const start = file.source.search(DEFINE_EMAIL_CALL);
    if (start === -1) {
      continue;
    }
    const id = LITERAL_ID.exec(file.source.slice(start))?.[1];
    if (id === undefined) {
      withoutId.push(file.path);
    } else {
      templates.push({ path: file.path, source: file.source, id });
    }
  }
  return { templates, withoutId };
}

const TRANSLATE_CALL = /\bt\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;

function emailMessagesPath(id: string): string {
  const [module, name] = id.split(".");
  return `${module}.emails.${name}`;
}

function lookup(messages: unknown, path: string): unknown {
  let current: unknown = messages;
  for (const segment of path.split(".")) {
    if (
      typeof current !== "object" ||
      current === null ||
      !Object.hasOwn(current, segment)
    ) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

type KeyCheck = {
  key: string;
  label: string;
  exists: (group: unknown) => boolean;
};

function keyChecksOf(source: string): KeyCheck[] {
  return [...source.matchAll(TRANSLATE_CALL)].flatMap((match) => {
    const [, double, single, template] = match;
    const literal = double ?? single;
    if (literal !== undefined) {
      return [exactCheck(literal)];
    }
    const dynamicStart = template!.indexOf("${");
    return dynamicStart === -1
      ? [exactCheck(template!)]
      : [prefixCheck(template!.slice(0, dynamicStart))];
  });
}

function exactCheck(key: string): KeyCheck {
  return {
    key,
    label: key,
    exists: (group) => typeof lookup(group, key) === "string",
  };
}

function prefixCheck(prefix: string): KeyCheck {
  return {
    key: prefix,
    label: `${prefix}*`,
    exists: (group) =>
      typeof group === "object" &&
      group !== null &&
      Object.keys(group).some((key) => key.startsWith(prefix)),
  };
}

export function findMissingEmailMessageKeys(input: {
  files: EmailMessageFile[];
  messages: Record<string, unknown>;
  locales: readonly string[];
}): string[] {
  return input.files.flatMap((file) => {
    const base = emailMessagesPath(file.id);
    const checks = keyChecksOf(file.source);
    return input.locales.flatMap((locale) => {
      const group = lookup(input.messages[locale], base);
      return checks
        .filter((check) => !check.exists(group))
        .map(
          (check) =>
            `${file.path}: missing ${locale} message ${base}.${check.label}`,
        );
    });
  });
}
