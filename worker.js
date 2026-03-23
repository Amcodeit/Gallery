// Web Worker for processing images with watermark

self.onmessage = async function(e) {
  const { type, payload } = e.data;

  if (type === 'PROCESS_IMAGE') {
    await processAndSend(payload);
  } else if (type === 'PROCESS_BATCH') {
    // Process items in sequence to avoid memory overload
    for (const item of payload) {
      await processAndSend(item);
    }
    self.postMessage({ type: 'BATCH_COMPLETE' });
  }
};

async function processAndSend({ id, url, text }) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    const blob = await response.blob();
    
    // Use createImageBitmap which directly runs in background thread
    const bitmap = await createImageBitmap(blob);
    
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    
    // Draw original image
    ctx.drawImage(bitmap, 0, 0);
    
    // Draw Watermark
    // Scale font size according to image resolution (e.g., 5% of height)
    const fontSize = Math.max(20, Math.floor(bitmap.height * 0.05));
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    
    // Adding slight shadow for better visibility on white backgrounds
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    
    const margin = Math.floor(bitmap.width * 0.03);
    ctx.fillText(text, bitmap.width - margin, bitmap.height - margin);
    
    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    
    self.postMessage({
      type: 'PROCESS_COMPLETE',
      id,
      success: true,
      blob: outBlob
    });
    
  } catch (err) {
    self.postMessage({
      type: 'PROCESS_ERROR',
      id,
      success: false,
      message: err.message
    });
  }
}
