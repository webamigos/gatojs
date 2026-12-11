export async function clearServerEntries(): Promise<boolean> {
  try {
    const response = await window.fetch("/api/gato/devtools/entries", {
      method: "DELETE",
    });
    return response.ok;
  } catch {
    return false;
  }
}
