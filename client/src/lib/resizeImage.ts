// Shrinks a photo in the browser before it is sent for caption writing: the longest side becomes at most
// maxSide pixels and it is re-encoded as JPEG. This keeps the request small (well under the server's 4 MB limit)
// and drops camera metadata such as GPS location.
// Photo resize
// UNIQUE 4: part of Captions from a photo (makes the photo small and removes GPS location before it is sent)
// The photo is made smaller in the browser (max 1280px) before it is sent.
export async function resizeImage(file: File, maxSide = 1280, quality = 0.85): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // e.g. HEIC photos, which most browsers cannot open
    throw new Error('This image format is not supported. Please use a JPEG, PNG or WebP photo.');
  }

  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process this image.');
  // JPEG has no transparency: paint white behind transparent PNGs instead of black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return canvas.toDataURL('image/jpeg', quality);
}
