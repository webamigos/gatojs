import {
  REQUEST_SCHEMA_TEXT,
  UNREAD_DATA_MODEL,
} from "./request-data-model.fixture";

type Query = (args: unknown) => Promise<unknown>;

interface ExtensionHooks {
  $allModels: {
    $allOperations(params: {
      model: string;
      operation: string;
      args: unknown;
      query: Query;
      __internalParams?: unknown;
    }): Promise<unknown>;
  };
  [operation: `$${string}Raw${string}`]: (params: {
    operation: string;
    args: unknown;
    query: Query;
    __internalParams?: unknown;
  }) => Promise<unknown>;
}

export function hooksOf(
  extension: unknown,
  inlineSchema: string = REQUEST_SCHEMA_TEXT,
  models: unknown = UNREAD_DATA_MODEL,
): ExtensionHooks {
  let hooks: ExtensionHooks | undefined;
  (extension as (client: unknown) => unknown)({
    _runtimeDataModel: { models },
    _engineConfig: { inlineSchema },
    $extends: (registered: { query: ExtensionHooks }) => {
      hooks = registered.query;
      return registered;
    },
  });
  if (hooks === undefined) {
    throw new Error("the extension registered no query hooks");
  }
  return hooks;
}
