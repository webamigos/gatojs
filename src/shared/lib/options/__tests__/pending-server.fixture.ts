import type { OptionPage, SearchOptions } from "../option-page";

export interface PendingRequest {
  query: string;
  signal: AbortSignal;
  answer: (page: OptionPage) => void;
  fail: () => void;
}

export function pendingServer() {
  const requests: PendingRequest[] = [];
  const search: SearchOptions = (query, signal) => {
    const { promise, resolve, reject } = Promise.withResolvers<OptionPage>();
    requests.push({
      query,
      signal,
      answer: resolve,
      fail: () => reject(new Error("the server is down")),
    });
    return promise;
  };
  return {
    search,
    queries: () => requests.map(({ query }) => query),
    request: (index: number): PendingRequest => {
      const request = requests[index];
      if (request === undefined) {
        throw new Error(
          `request ${index} was not sent, sent: ${JSON.stringify(requests.map(({ query }) => query))}`,
        );
      }
      return request;
    },
  };
}
