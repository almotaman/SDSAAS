const IMAGE_QUALITY = 0.85;
const MAX_UPLOAD_SIZE = 4 * 1024 * 1024;

export async function optimizeUploadImage(
  file: File,
  maxDimension = 1600,
): Promise<File> {
  if (!file.type.startsWith('image/') || !Number.isFinite(maxDimension) || maxDimension < 1) {
    return file;
  }

  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDimension / bitmap.width, maxDimension / bitmap.height);
    const wasResized = scale < 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;

    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    let output = await canvasBlob(canvas, 'image/webp');
    if (!output || output.type !== 'image/webp') {
      output = await canvasBlob(canvas, 'image/jpeg');
    }
    if (!output) return file;

    if (output.size > MAX_UPLOAD_SIZE) {
      let retryScale = scale;
      while (output.size > MAX_UPLOAD_SIZE && retryScale > 0.002) {
        retryScale *= 0.8;
        canvas.width = Math.max(1, Math.round(bitmap.width * retryScale));
        canvas.height = Math.max(1, Math.round(bitmap.height * retryScale));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        output = await canvasBlob(canvas, output.type);
        if (!output) return file;
      }
    }

    if (
      output.size > MAX_UPLOAD_SIZE ||
      (!wasResized && output.size >= file.size && file.size <= MAX_UPLOAD_SIZE)
    ) {
      return file;
    }
    const extension = output.type === 'image/webp' ? 'webp' : 'jpg';
    const filename = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([output], `${filename}.${extension}`, { type: output.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, IMAGE_QUALITY));
}
