export type DeleteBatch = (limit: number) => Promise<{ count: number }>;

export async function deleteInBatches(
  deleteBatch: DeleteBatch,
  {
    batchSize,
    shouldContinue,
  }: { batchSize: number; shouldContinue: () => boolean },
): Promise<number> {
  let deleted = 0;
  let count = batchSize;
  while (count === batchSize && shouldContinue()) {
    ({ count } = await deleteBatch(batchSize));
    deleted += count;
  }
  return deleted;
}
