type RequestMemoReader = () => Map<string, unknown>;

const READER_KEY = Symbol.for("gatojs.request-memo.reader");

type GlobalWithReader = typeof globalThis & {
  [READER_KEY]?: RequestMemoReader;
};

// WHY: the production server bundles this module into several chunks, so every copy must share
// one reader. The reader uses React, and code that runs in the worker must not import React.
export function registerRequestMemo(reader: RequestMemoReader): void {
  (globalThis as GlobalWithReader)[READER_KEY] = reader;
}

export function currentRequestMemo(): Map<string, unknown> | undefined {
  return (globalThis as GlobalWithReader)[READER_KEY]?.();
}
