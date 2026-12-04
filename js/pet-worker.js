const libraryUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
const modelName = 'Xenova/dinov2-small';
let setup;

function loadModel(id) {
  if (!setup) setup = import(libraryUrl).then(async ({ env, pipeline, RawImage }) => {
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const extract = await pipeline('image-feature-extraction', modelName, {
      dtype: 'q8', device: 'wasm',
      progress_callback: info => {
        if (info.status === 'progress' && info.file?.endsWith('.onnx')) {
          self.postMessage({ id, progress: Math.floor(info.progress) });
        }
      },
    });
    return { extract, RawImage };
  }).catch(error => { setup = null; throw error; });
  return setup;
}

self.onmessage = async ({ data: { id, photo } }) => {
  try {
    const { extract, RawImage } = await loadModel(id);
    const input = await RawImage.fromBlob(photo);
    // This DINOv2 export has no pooler. Its first hidden-state token represents the image.
    const output = await extract(input);
    const vector = Array.from(output.data.slice(0, 384));
    const norm = Math.hypot(...vector);
    if (vector.length !== 384 || !Number.isFinite(norm) || norm < 1e-6) throw Error('Invalid model output');
    self.postMessage({ id, vector: vector.map(value => value / norm) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error).slice(0, 220) });
  }
};
