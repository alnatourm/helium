/**
 * Helium AI — Local Browser Inference Worker
 *
 * Runs quantized small language models directly on CPU (WebAssembly SIMD)
 * via Transformers.js v4. Supports optional WebGPU acceleration when available.
 * Zero backend server required; weights cache locally for offline reuse.
 */

const TRANSFORMERS_CDN =
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

let transformersModule = null;
let generator = null;
let activeModelId = null;
let activeDevice = null;
let activeDtype = null;
let stoppingCriteria = null;

async function ensureLibrary() {
  if (!transformersModule) {
    self.postMessage({ type: 'status', status: 'loading-lib', message: 'Loading inference runtime…' });
    transformersModule = await import(TRANSFORMERS_CDN);
    const { env } = transformersModule;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    // Avoid SharedArrayBuffer errors on hosts without COOP/COEP headers (mobile Safari, GitHub Pages, etc.)
    if (env.backends?.onnx?.wasm && !self.crossOriginIsolated) {
      env.backends.onnx.wasm.numThreads = 1;
    }
  }
  return transformersModule;
}

async function loadModel({ modelId, device = 'wasm', dtype = 'q4' }) {
  try {
    const { pipeline, InterruptableStoppingCriteria } = await ensureLibrary();

    // Release previous model if switching
    if (generator && (activeModelId !== modelId || activeDevice !== device || activeDtype !== dtype)) {
      if (typeof generator.dispose === 'function') {
        await generator.dispose();
      }
      generator = null;
    }

    if (generator && activeModelId === modelId) {
      self.postMessage({ type: 'ready', modelId, device, dtype });
      return;
    }

    self.postMessage({
      type: 'status',
      status: 'downloading',
      message: `Downloading ${modelId} (${dtype}, ${device.toUpperCase()})…`,
    });

    const fileProgress = new Map();

    generator = await pipeline('text-generation', modelId, {
      device,
      dtype,
      progress_callback: (info) => {
        if (info.status === 'progress' && info.file) {
          fileProgress.set(info.file, {
            loaded: info.loaded || 0,
            total: info.total || 0,
          });
          let loaded = 0;
          let total = 0;
          for (const item of fileProgress.values()) {
            loaded += item.loaded;
            total += item.total;
          }
          const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;
          self.postMessage({
            type: 'progress',
            file: info.file,
            progress: pct,
            loaded,
            total,
          });
        } else if (info.status === 'ready') {
          self.postMessage({
            type: 'status',
            status: 'initializing',
            message: 'Initializing model weights…',
          });
        }
      },
    });

    activeModelId = modelId;
    activeDevice = device;
    activeDtype = dtype;
    stoppingCriteria = InterruptableStoppingCriteria ? new InterruptableStoppingCriteria() : null;

    self.postMessage({ type: 'ready', modelId, device, dtype });
  } catch (err) {
    generator = null;
    activeModelId = null;
    self.postMessage({
      type: 'error',
      message: err?.message || 'Failed to load model in browser.',
    });
  }
}

async function generate({ messages, maxNewTokens = 256, temperature = 0.4, requestId }) {
  if (!generator || !transformersModule) {
    self.postMessage({
      type: 'error',
      requestId,
      message: 'No model is loaded yet. Open the Model tab to download a local model.',
    });
    return;
  }

  const { TextStreamer } = transformersModule;
  if (stoppingCriteria) stoppingCriteria.reset();

  const startedAt = performance.now();
  let tokenCount = 0;
  let emittedText = '';

  try {
    const streamer = new TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (chunk) => {
        if (!chunk) return;
        tokenCount += 1;
        emittedText += chunk;
        self.postMessage({
          type: 'token',
          requestId,
          chunk,
        });
      },
    });

    const genOptions = {
      max_new_tokens: maxNewTokens,
      do_sample: temperature > 0,
      temperature: temperature > 0 ? temperature : undefined,
      repetition_penalty: 1.08,
      streamer,
    };
    if (stoppingCriteria) {
      genOptions.stopping_criteria = stoppingCriteria;
    }

    const output = await generator(messages, genOptions);
    const elapsedSec = Math.max((performance.now() - startedAt) / 1000, 0.001);

    let finalText = emittedText;
    if (!finalText && Array.isArray(output) && output[0]?.generated_text) {
      const gen = output[0].generated_text;
      if (Array.isArray(gen)) {
        finalText = gen.at(-1)?.content || '';
      } else if (typeof gen === 'string') {
        finalText = gen;
      }
    }

    // Strip Qwen3 <think>...</think> blocks if present in very short replies so UI stays tidy
    finalText = finalText.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

    self.postMessage({
      type: 'done',
      requestId,
      text: finalText,
      tokens: tokenCount,
      tokPerSec: Number((tokenCount / elapsedSec).toFixed(1)),
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      message: err?.message || 'Generation failed.',
    });
  }
}

async function unloadModel() {
  if (generator && typeof generator.dispose === 'function') {
    await generator.dispose();
  }
  generator = null;
  activeModelId = null;
  activeDevice = null;
  activeDtype = null;
  self.postMessage({ type: 'unloaded' });
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  switch (data.type) {
    case 'load':
      loadModel(data);
      break;
    case 'generate':
      generate(data);
      break;
    case 'interrupt':
      if (stoppingCriteria) stoppingCriteria.interrupt();
      break;
    case 'unload':
      unloadModel();
      break;
    default:
      break;
  }
});
