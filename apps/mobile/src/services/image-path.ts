const ABSOLUTE_URI_PREFIXES = [
  'file://',
  'content://',
  'http://',
  'https://',
  'data:',
] as const;

export function buildThumbnailRelativePath(mealId: string): string {
  return `thumbnails/${mealId}.jpg`;
}

export function joinThumbnailUri(
  documentDirectory: string | null | undefined,
  relativePath: string | null | undefined
): string | null {
  if (!relativePath) {
    return null;
  }
  const trimmedRel = relativePath.trim();
  if (trimmedRel.length === 0) {
    return null;
  }

  for (const prefix of ABSOLUTE_URI_PREFIXES) {
    if (trimmedRel.startsWith(prefix)) {
      return trimmedRel;
    }
  }

  if (!documentDirectory) {
    return null;
  }
  const trimmedDir = documentDirectory.trim();
  if (trimmedDir.length === 0) {
    return null;
  }

  const normalizedDir = trimmedDir.replace(/\/+$/, '');
  const normalizedRel = trimmedRel.replace(/^\/+/, '');
  return `${normalizedDir}/${normalizedRel}`;
}

export function resolveThumbnailUri(
  relativePath: string | null | undefined,
  documentDirectory: string | null | undefined
): string | null {
  return joinThumbnailUri(documentDirectory, relativePath);
}
