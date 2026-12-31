const NAME_WITHOUT_HEADER = "export";

export function fileNameOf(contentDisposition: string | null): string {
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/)?.[1];
  try {
    return decodeURIComponent(encoded ?? NAME_WITHOUT_HEADER);
  } catch {
    return NAME_WITHOUT_HEADER;
  }
}

export function saveFile(file: Blob, name: string): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}
