/** Takes a drawn page as an ImageBitmap, answers with a JPEG Blob. */
onmessage = async (event: MessageEvent<ImageBitmap>) => {
  const bitmap = event.data
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(bitmap)
  postMessage(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 }))
}
