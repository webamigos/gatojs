type NoOp = (...args: unknown[]) => undefined;

const noOp: NoOp = () => undefined;

export const revalidatePath: NoOp = noOp;
export const revalidateTag: NoOp = noOp;
export const updateTag: NoOp = noOp;
export const refresh: NoOp = noOp;

type UnstableCache = <Callback>(
  callback: Callback,
  ...options: unknown[]
) => Callback;

export const unstable_cache: UnstableCache = (callback) => callback;
