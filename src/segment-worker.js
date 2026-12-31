import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm';
import model from '../vendor/u2netp/u2netp.onnx';

env.wasm.wasmBinary = wasm;
env.wasm.numThreads = 1;

const side = 320, pixels = side * side;
async function segment(image) {
  const bitmap = await createImageBitmap(image, { resizeWidth: side, resizeHeight: side, resizeQuality: 'high' });
  const canvas = new OffscreenCanvas(side, side), ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const input = ctx.getImageData(0, 0, side, side);
  const rgb = new Float32Array(3 * pixels);
  let peak = 1;
  for (let i = 0; i < input.data.length; i += 4) peak = Math.max(peak, input.data[i], input.data[i+1], input.data[i+2]);
  for (let i = 0; i < pixels; i++) {
    rgb[i] = (input.data[4*i] / peak - .485) / .229;
    rgb[pixels+i] = (input.data[4*i+1] / peak - .456) / .224;
    rgb[2*pixels+i] = (input.data[4*i+2] / peak - .406) / .225;
  }
  const session = await InferenceSession.create(model, { executionProviders: ['wasm'] });
  const tensor = new Tensor('float32', rgb, [1, 3, side, side]);
  const [name] = session.outputNames;
  const result = await session.run({ [session.inputNames[0]]: tensor }, [name]);
  const mask = result[name].data;
  let low = 1, high = 0;
  for (const value of mask) { low = Math.min(low, value); high = Math.max(high, value); }
  if (!(high - low > .05)) throw new Error('Uncertain mask');
  for (let i = 0; i < pixels; i++) input.data[4*i+3] = 255 * (mask[i] - low) / (high - low);
  ctx.putImageData(input, 0, 0);
  const { width, height, data } = image;
  const full = new OffscreenCanvas(width, height).getContext('2d');
  full.drawImage(canvas, 0, 0, width, height);
  const alpha = full.getImageData(0, 0, width, height).data;
  let removed = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] && alpha[i] < 128) removed++;
    data[i] *= alpha[i] / 255;
  }
  return { data, removed };
}

self.onmessage = async event => {
  // Chrome delivers the dedicated worker's private channel with an empty origin and no source.
  if (event.origin !== '' || event.source !== null || !event.isTrusted) return;
  try {
    const image = event.data;
    if (!(image instanceof ImageData) || image.width * image.height > 16000000) throw new Error('Invalid image');
    const result = await segment(image);
    self.postMessage(result, [result.data.buffer]);
  } catch {
    self.postMessage(null);
  }
};
