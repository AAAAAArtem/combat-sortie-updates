const MAX_RAW_BYTES = 5 * 1024 * 1024; // 5 MB
const TARGET_SIZE_PX = 192;
const MAX_DATA_URL_LENGTH = 240_000;

export async function processChevronImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Оберіть файл зображення (PNG, JPG, WebP або SVG).');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Розмір файлу перевищує 5 МБ. Оберіть менше зображення.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося прочитати зображення. Перевірте формат файлу.'));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || TARGET_SIZE_PX;
    const naturalH = img.naturalHeight || TARGET_SIZE_PX;
    const scale = Math.min(TARGET_SIZE_PX / naturalW, TARGET_SIZE_PX / naturalH);
    const drawW = Math.max(1, Math.round(naturalW * scale));
    const drawH = Math.max(1, Math.round(naturalH * scale));
    const offsetX = Math.round((TARGET_SIZE_PX - drawW) / 2);
    const offsetY = Math.round((TARGET_SIZE_PX - drawH) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE_PX;
    canvas.height = TARGET_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не вдалося підготувати зображення в браузері.');
    }
    ctx.clearRect(0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    // Prefer WebP for compact alpha transparency, fallback to PNG / JPEG
    const webp = canvas.toDataURL('image/webp', 0.9);
    if (webp.startsWith('data:image/webp;base64,') && webp.length <= MAX_DATA_URL_LENGTH) {
      return webp;
    }

    const png = canvas.toDataURL('image/png');
    if (png.length <= MAX_DATA_URL_LENGTH) {
      return png;
    }

    const jpeg = canvas.toDataURL('image/jpeg', 0.85);
    if (jpeg.length <= MAX_DATA_URL_LENGTH) {
      return jpeg;
    }

    throw new Error('Не вдалося стиснути шеврон до допустимого розміру для збереження в базі.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
