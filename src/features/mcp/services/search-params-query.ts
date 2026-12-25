export type SearchParams = Record<string, string | string[] | undefined>;

export function searchParamsQuery(searchParams: SearchParams): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(searchParams)) {
    for (const single of [value ?? []].flat()) {
      query.append(name, single);
    }
  }
  return query.toString();
}
