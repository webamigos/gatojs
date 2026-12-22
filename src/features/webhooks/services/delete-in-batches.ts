const BATCH_SIZE = 5000;

export type DeleteBatch = (limit: number) => Promise<{ count: number }>;

export async function deleteInBatches(
  deleteBatch: DeleteBatch,
  signal?: AbortSignal,
): Promise<number> {
  let deleted = 0;
  let count = BATCH_SIZE;
  while (count === BATCH_SIZE) {
    signal?.throwIfAborted();
    ({ count } = await deleteBatch(BATCH_SIZE));
    deleted += count;
  }
  return deleted;
}
