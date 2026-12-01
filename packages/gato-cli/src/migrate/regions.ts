const LEGACY_REGION_MARKER =
  /(?<![A-Za-z0-9_-])wa:(relations|modules|services|ci-integration|workspaces):(start|end)(?![A-Za-z0-9_-])/g;

export function hasLegacyRegionMarker(content: string): boolean {
  return new RegExp(LEGACY_REGION_MARKER.source).test(content);
}

export function migrateRegionMarkers(content: string): string {
  return content.replace(LEGACY_REGION_MARKER, "gato:$1:$2");
}
