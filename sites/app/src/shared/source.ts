/**
 * The part of a source url that names the image, without its query. The query can change
 * while the image stays the same, so a tool compares this to tell a new FOV.
 */
export function fieldOf(sourceUrl: string | null): string | null {
  return sourceUrl === null ? null : sourceUrl.split("?")[0];
}
