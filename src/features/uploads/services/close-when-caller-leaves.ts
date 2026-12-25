export function closeWhenCallerLeaves(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): void {
  // WHY: Next.js never touches the body when the caller leaves before the answer
  // starts, and its file or connection stays open. Once the answer has started,
  // Next.js holds the stream and closes it, and this cancel is refused.
  const close = () => {
    body.cancel().catch(() => undefined);
  };
  if (signal.aborted) {
    close();
  }
  signal.addEventListener("abort", close);
}
