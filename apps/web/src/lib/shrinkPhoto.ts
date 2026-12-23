/** What a browser shows and the reader takes; a phone's own format (HEIC) is written as JPEG where it can be decoded. */
const PLAIN = /^image\/(jpeg|png|webp|gif)$/;

/**
 * A phone camera writes 10-25 MB photos of a page that reads perfectly at a
 * quarter of that. Scaling one down here keeps the upload inside the server's
 * limit and off a slow connection; anything that is not an image, or that
 * cannot be decoded, is sent exactly as it is.
 */
export async function shrinkPhoto(file: File, { over = 4 * 1024 * 1024, maxSide = 2600 } = {}): Promise<File> {
  const plain = PLAIN.test(file.type);
  if (!file.type.startsWith("image/") || (plain && file.size <= over)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    if (!blob || (plain && blob.size >= file.size)) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
