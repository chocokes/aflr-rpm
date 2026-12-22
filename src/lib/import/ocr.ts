import type { Worker as TesseractWorker } from 'tesseract.js';

/**
 * On-device OCR with Tesseract.js. The worker, WebAssembly core and language data are self-hosted
 * under /tesseract (no CDN), cached by the service worker after first use, so OCR works offline.
 */
export type OcrLang = 'eng' | 'eng+fil';
let worker: TesseractWorker | null = null;
let workerLang: OcrLang | null = null;
let progressCb: ((p: number) => void) | null = null;

async function getWorker(lang: OcrLang): Promise<TesseractWorker> {
  if (worker && workerLang === lang) return worker;
  await terminateOcr();
  const { createWorker, OEM } = await import('tesseract.js');
  const base = new URL('/tesseract/', location.origin).href;
  worker = await createWorker(lang.split('+'), OEM.LSTM_ONLY, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none', // the service worker already caches /tesseract/
    logger: (m) => { if (m.status === 'recognizing text') progressCb?.(m.progress); },
    errorHandler: () => {}, // the failed call rejects too; without this the library also throws an uncaught error
  });
  workerLang = lang;
  return worker;
}

export interface OcrResult { text: string; confidence: number }

export async function ocrImage(image: Blob | HTMLCanvasElement | OffscreenCanvas, lang: OcrLang, onProgress?: (p: number) => void): Promise<OcrResult> {
  const w = await getWorker(lang);
  progressCb = onProgress ?? null;
  try {
    let input: Blob | HTMLCanvasElement = image as Blob | HTMLCanvasElement;
    if (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas) input = await image.convertToBlob({ type: 'image/png' });
    const { data } = await w.recognize(input);
    return { text: data.text ?? '', confidence: (data.confidence ?? 0) / 100 };
  } finally {
    progressCb = null;
  }
}

export async function terminateOcr() {
  if (worker) await worker.terminate().catch(() => {});
  worker = null;
  workerLang = null;
}
