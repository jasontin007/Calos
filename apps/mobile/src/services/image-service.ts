import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { buildThumbnailRelativePath, joinThumbnailUri } from './image-path';

export interface PreparedAiImage {
  tempUri: string;
  base64: string;
  mimeType: 'image/jpeg';
}

const AI_MAX_EDGE_PX = 1024;
const AI_JPEG_QUALITY = 0.75;
const THUMB_MAX_EDGE_PX = 800;
const THUMB_JPEG_QUALITY = 0.7;

function getDocumentDirectoryUri(): string | null {
  try {
    return Paths.document.uri;
  } catch {
    return null;
  }
}

async function resizeAndExportJpeg(
  uri: string,
  maxEdge: number,
  compress: number,
  includeBase64: boolean
): Promise<{ uri: string; base64?: string }> {
  const initialRef = await ImageManipulator.manipulate(uri).renderAsync();
  const { width, height } = initialRef;
  const longestEdge = Math.max(width, height);

  let outputRef = initialRef;
  if (longestEdge > maxEdge) {
    const resizeTarget =
      width >= height ? { width: maxEdge } : { height: maxEdge };
    outputRef = await ImageManipulator.manipulate(initialRef)
      .resize(resizeTarget)
      .renderAsync();
  }

  const result = await outputRef.saveAsync({
    compress,
    format: SaveFormat.JPEG,
    base64: includeBase64,
  });

  return {
    uri: result.uri,
    base64: result.base64,
  };
}

export async function prepareAiUploadImage(uri: string): Promise<PreparedAiImage> {
  const result = await resizeAndExportJpeg(
    uri,
    AI_MAX_EDGE_PX,
    AI_JPEG_QUALITY,
    true
  );

  let base64 = result.base64;
  if (!base64 || base64.length === 0) {
    base64 = await new File(result.uri).base64();
  }

  return {
    tempUri: result.uri,
    base64,
    mimeType: 'image/jpeg',
  };
}

export async function saveMealThumbnail(
  uri: string,
  mealId: string
): Promise<string> {
  const thumbnailsDir = new Directory(Paths.document, 'thumbnails');
  thumbnailsDir.create({ intermediates: true, idempotent: true });

  const manipulated = await resizeAndExportJpeg(
    uri,
    THUMB_MAX_EDGE_PX,
    THUMB_JPEG_QUALITY,
    false
  );

  const relativePath = buildThumbnailRelativePath(mealId);
  const destFile = new File(thumbnailsDir, `${mealId}.jpg`);

  await new File(manipulated.uri).copy(destFile, { overwrite: true });

  if (manipulated.uri !== uri) {
    await cleanupTempImage(manipulated.uri);
  }

  return relativePath;
}

export function resolveThumbnailUri(
  relativePath: string | null | undefined
): string | null {
  return joinThumbnailUri(getDocumentDirectoryUri(), relativePath);
}

export async function checkThumbnailExists(
  relativePath: string | null | undefined
): Promise<boolean> {
  const uri = resolveThumbnailUri(relativePath);
  if (!uri) {
    return false;
  }
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

export async function readThumbnailBase64(
  relativePath: string | null | undefined
): Promise<string | null> {
  const uri = resolveThumbnailUri(relativePath);
  if (!uri) {
    return null;
  }
  try {
    const file = new File(uri);
    if (!file.exists) {
      return null;
    }
    const base64 = await file.base64();
    return base64 && base64.length > 0 ? base64 : null;
  } catch {
    return null;
  }
}

export async function deleteThumbnail(
  relativePath: string | null | undefined
): Promise<void> {
  const uri = resolveThumbnailUri(relativePath);
  if (!uri) {
    return;
  }
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore deletion errors for missing files
  }
}

export async function cleanupTempImage(
  uri: string | null | undefined
): Promise<void> {
  if (!uri || !uri.startsWith('file://')) {
    return;
  }
  const docDir = getDocumentDirectoryUri();
  if (docDir && uri.startsWith(`${docDir.replace(/\/+$/, '')}/thumbnails/`)) {
    return;
  }
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore cleanup errors for temp cache files
  }
}
