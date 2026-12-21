// 封面照片：縮到 1280px 內、轉 JPEG，檔案小、上傳快
export async function shrinkImage(source) {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!result) throw new Error('圖片處理失敗');
  return result;
}
