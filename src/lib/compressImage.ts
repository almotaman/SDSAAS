const MAX_DIMENSION = 1600;
const MAX_UPLOAD_SIZE = 4 * 1024 * 1024;
const IMAGE_QUALITY = 0.82;

export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file to upload.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be opened. Try choosing another photo.');
  }

  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare this photo for upload.');

    let scale = Math.min(1, MAX_DIMENSION / bitmap.width, MAX_DIMENSION / bitmap.height);
    while (scale >= 0.1) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const webp = await canvasBlob(canvas, 'image/webp');
      const blob = webp?.type === 'image/webp'
        ? webp
        : await canvasBlob(canvas, 'image/jpeg');
      if (!blob) throw new Error('Your browser could not prepare this photo for upload.');
      if (blob.size <= MAX_UPLOAD_SIZE) {
        const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
        const filename = file.name.replace(/\.[^.]+$/, '') || 'photo';
        return new File([blob], `${filename}.${extension}`, { type: blob.type });
      }

      scale *= 0.85;
    }

    throw new Error('This photo is too detailed to upload. Try a smaller image.');
  } finally {
    bitmap.close();
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, IMAGE_QUALITY));
}
