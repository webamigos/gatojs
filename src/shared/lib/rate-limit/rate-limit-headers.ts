import { WINDOW_SECONDS, type PolicyState } from "./consume-policies";

export function rateLimitHeaders(
  quotas: readonly PolicyState[],
): Record<string, string> {
  if (quotas.length === 0) {
    return {};
  }
  return {
    "RateLimit-Policy": quotas
      .map(({ name, max }) => `"${name}";q=${max};w=${WINDOW_SECONDS}`)
      .join(", "),
    RateLimit: quotas
      .map(
        ({ name, remaining, resetSeconds }) =>
          `"${name}";a=${remaining};w=${resetSeconds}`,
      )
      .join(", "),
  };
}
