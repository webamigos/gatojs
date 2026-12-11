import { createEntryStore } from "../contracts/entry-store";

const MAX_ENTRIES = 2000;

export const devtoolsEntryStore = createEntryStore({
  maxEntries: MAX_ENTRIES,
});
