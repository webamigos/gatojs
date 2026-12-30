import { parseDocument, type Document } from "yaml";

export function parseYamlDocument(source: string, path: string): Document {
  const document = parseDocument(source);
  const [error] = document.errors;
  if (error !== undefined) {
    throw new Error(`${path} is not valid YAML: ${error.message}`);
  }
  return document;
}
