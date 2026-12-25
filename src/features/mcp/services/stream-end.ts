export function isEventStream({ headers }: Response): boolean {
  return headers.get("content-type")?.startsWith("text/event-stream") ?? false;
}

// WHY: Next.js neither reads nor cancels an answer whose caller has left. Without a limit on what
// waits for the reader, the stream reaches its end anyway.
const READS_WITHOUT_A_READER = new CountQueuingStrategy({
  highWaterMark: Number.POSITIVE_INFINITY,
});

export function withStreamEnd(
  answer: Response,
  onEnd: () => Promise<void>,
): Response {
  const watcher = { flush: onEnd, cancel: onEnd };
  return new Response(
    answer.body?.pipeThrough(
      new TransformStream(watcher, undefined, READS_WITHOUT_A_READER),
    ),
    answer,
  );
}
