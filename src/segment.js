// The worker owns a fresh canvas readback and releases its model and WASM heap on exit.
export async function segmentBackground(image) {
  if (!(image instanceof ImageData) || image.width * image.height > 16000000) throw new Error('Use an image up to 16 megapixels.');
  const bytes = Uint8Array.fromBase64(SEGMENT_WORKER_GZIP);
  const source = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const url = URL.createObjectURL(new Blob([await new Response(source).arrayBuffer()], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url, { type: 'module' });
    return await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('Could not isolate the subject on this device. Try solid background removal.'));
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => data ? resolve(data) : fail();
      worker.postMessage(image, [image.data.buffer]);
    });
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}
