function rejectOnAbort(
  signal: AbortSignal,
  settled: AbortSignal,
): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      signal: settled,
    });
  });
}

export async function orAbort<T>(
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const settled = new AbortController();

  try {
    return await Promise.race([rejectOnAbort(signal, settled.signal), work()]);
  } finally {
    // WHY: a listener left on a long-lived signal keeps the whole answer in memory.
    settled.abort();
  }
}
