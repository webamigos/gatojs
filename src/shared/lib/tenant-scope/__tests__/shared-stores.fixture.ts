export function clearSharedStores(): void {
  for (const key of Object.getOwnPropertySymbols(globalThis)) {
    if (key.description?.startsWith("gatojs.")) {
      Reflect.deleteProperty(globalThis, key);
    }
  }
}
