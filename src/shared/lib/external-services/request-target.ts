export type QueryValue = string | number | boolean;

export type ServiceQuery = Record<
  string,
  QueryValue | readonly QueryValue[] | undefined
>;

type PathParams = Record<string, string | number>;

const PLACEHOLDER = /^\{(\w+)\}$/;
// WHY: no percent sign, backslash or control character: the URL parser or the receiver would turn them into another path.
const LITERAL_SEGMENT = /^[\w.~!$&'()*+,;=:@-]+$/;
const PATH_SEPARATOR = /[/\\]/;

export class ServiceRequestError extends Error {
  name = "ServiceRequestError";
}

function isDotSegment(segment: string): boolean {
  return segment === "." || segment === "..";
}

function templateSegments(template: string): string[] {
  const [beforeFirstSlash, ...segments] = template.split("/");
  if (beforeFirstSlash !== "" || segments.length === 0) {
    throw new ServiceRequestError("A path template must start with one slash");
  }

  return segments;
}

function placeholderName(segment: string): string | undefined {
  return PLACEHOLDER.exec(segment)?.[1];
}

function assertLiteralSegment(segment: string): void {
  if (!LITERAL_SEGMENT.test(segment) || isDotSegment(segment)) {
    throw new ServiceRequestError(
      "A path template has a segment that is neither plain text nor a whole {parameter}",
    );
  }
}

function encodedParam(name: string, params: PathParams): string {
  const value = Object.hasOwn(params, name) ? params[name] : undefined;
  if (value === undefined) {
    throw new ServiceRequestError(`Path parameter "${name}" is missing`);
  }

  const text = String(value);
  const isRefused =
    text === "" ||
    isDotSegment(text) ||
    PATH_SEPARATOR.test(text) ||
    !text.isWellFormed();
  if (isRefused) {
    throw new ServiceRequestError(
      `Path parameter "${name}" cannot be sent as one path segment`,
    );
  }

  return encodeURIComponent(text);
}

function assertParamsAreUsed(segments: string[], params: PathParams): void {
  const names = new Set(segments.map(placeholderName));
  const unused = Object.keys(params).find((name) => !names.has(name));
  if (unused !== undefined) {
    throw new ServiceRequestError(
      `Path parameter "${unused}" is not in the path template`,
    );
  }
}

function targetPath(template: string, params: PathParams): string {
  const segments = templateSegments(template);
  assertParamsAreUsed(segments, params);

  const encoded = segments.map((segment, index) => {
    const name = placeholderName(segment);
    if (name !== undefined) {
      return encodedParam(name, params);
    }

    const isLastSlash = segment === "" && index === segments.length - 1;
    if (!isLastSlash) {
      assertLiteralSegment(segment);
    }

    return segment;
  });

  return `/${encoded.join("/")}`;
}

function queryText(key: string, value: QueryValue): string {
  const text = String(value);
  if (!text.isWellFormed()) {
    throw new ServiceRequestError(
      `Query parameter "${key}" is not well-formed text`,
    );
  }

  return text;
}

function queryString(query: ServiceQuery): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (!key.isWellFormed()) {
      throw new ServiceRequestError(
        "The name of a query parameter is not well-formed text",
      );
    }

    for (const item of [value ?? []].flat()) {
      search.append(key, queryText(key, item));
    }
  }

  return search.toString();
}

export function requestTarget(
  baseUrl: string,
  template: string,
  input: { params?: PathParams; query?: ServiceQuery },
): URL {
  const base = new URL(baseUrl);
  const basePath = base.pathname.replace(/\/$/, "");
  const path = targetPath(template, input.params ?? {});

  const target = new URL(`${base.origin}${basePath}${path}`);
  target.search = queryString(input.query ?? {});

  return target;
}
