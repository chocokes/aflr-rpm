import type JSZipType from 'jszip';
import { ocrImage, terminateOcr, type OcrLang, type OcrResult } from './ocr';

/**
 * Text extraction for reviewer files. All processing happens on this device.
 * Uploaded files are untrusted: types are checked by content (magic bytes), sizes and page counts
 * are limited, ZIP entries are size-checked before decompression, and XML is parsed with the
 * browser's DOMParser (which never resolves external entities). Extracted text is treated as
 * data only — it is never executed or used as instructions for HIMMEL.
 */

export type FileKind = 'pdf' | 'docx' | 'pptx' | 'txt' | 'image';
export const ACCEPT = '.pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png,application/pdf,text/plain,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const LIMITS = {
  maxBytes: { pdf: 60 * 1024 * 1024, docx: 30 * 1024 * 1024, pptx: 60 * 1024 * 1024, txt: 5 * 1024 * 1024, image: 15 * 1024 * 1024 } as Record<FileKind, number>,
  maxPages: 500,
  maxOcrPages: 80,
  maxZipEntryBytes: 80 * 1024 * 1024,
};

export interface ExtractedPage { page: number; text: string; ocr: boolean; ocrConfidence?: number }
export interface Extraction { kind: FileKind; pages: ExtractedPage[]; usedOcr: boolean; warnings: string[] }
export type ExtractProgress = (p: { stage: string; page?: number; pages?: number; fraction?: number }) => void;

export class ImportError extends Error {
  constructor(message: string) { super(message); this.name = 'ImportError'; }
}

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

export async function detectKind(file: File): Promise<FileKind> {
  if (file.size === 0) throw new ImportError(`“${file.name}” is empty.`);
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  let kind: FileKind | null = null;
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) kind = 'pdf'; // %PDF-
  else if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) kind = 'image';
  else if (startsWith(head, [0xff, 0xd8, 0xff])) kind = 'image';
  else if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) kind = ext === 'pptx' ? 'pptx' : ext === 'docx' ? 'docx' : null;
  else if (ext === 'txt') {
    const sample = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    if (!sample.includes(0)) kind = 'txt';
  }
  if (!kind) throw new ImportError(`“${file.name}” is not a supported file. Use PDF, DOCX, PPTX, TXT, JPG or PNG. (Old .doc/.ppt files must be re-saved as .docx/.pptx.)`);
  if (file.size > LIMITS.maxBytes[kind]) throw new ImportError(`“${file.name}” is too large (limit ${Math.round(LIMITS.maxBytes[kind] / 1024 / 1024)} MB for this type).`);
  return kind;
}

export async function extractFile(file: File, opts: { ocrLang: OcrLang; ocr: boolean; onProgress?: ExtractProgress; signal?: AbortSignal }): Promise<Extraction> {
  const kind = await detectKind(file);
  switch (kind) {
    case 'pdf': return extractPdf(file, opts);
    case 'docx': return extractDocx(file, opts);
    case 'pptx': return extractPptx(file, opts);
    case 'txt': return extractTxt(file);
    case 'image': {
      if (!opts.ocr) throw new ImportError('Images need OCR. Turn on “Read scanned pages and images (OCR)”.');
      opts.onProgress?.({ stage: 'Reading text from image (OCR)…', page: 1, pages: 1 });
      await assertReadableImage(file);
      const r = await ocrOrCancel(file, opts, (f) => opts.onProgress?.({ stage: 'Reading text from image (OCR)…', page: 1, pages: 1, fraction: f }));
      return { kind, pages: [{ page: 1, text: r.text, ocr: true, ocrConfidence: r.confidence }], usedOcr: true, warnings: r.confidence < 0.7 ? ['OCR confidence is low; check the extracted text carefully.'] : [] };
    }
  }
}

async function assertReadableImage(file: File) {
  try {
    (await createImageBitmap(file)).close();
  } catch {
    throw new ImportError(`“${file.name}” could not be opened. The image may be damaged; try taking or saving it again.`);
  }
}

/** OCR that stops at once when the user cancels, instead of finishing the page first. */
async function ocrOrCancel(image: Blob | HTMLCanvasElement, opts: { ocrLang: OcrLang; signal?: AbortSignal }, onProgress: (f: number) => void): Promise<OcrResult> {
  const { signal } = opts;
  if (signal?.aborted) throw new ImportError('Import cancelled.');
  let stop = () => {};
  const cancelled = new Promise<never>((_, reject) => { stop = () => { void terminateOcr(); reject(new ImportError('Import cancelled.')); }; });
  signal?.addEventListener('abort', stop);
  try {
    return await Promise.race([ocrImage(image, opts.ocrLang, onProgress), cancelled]);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/* ---------------- TXT ---------------- */
async function extractTxt(file: File): Promise<Extraction> {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
  const parts = text.split('\f');
  return { kind: 'txt', pages: parts.map((t, i) => ({ page: i + 1, text: t.replace(/\r\n?/g, '\n'), ocr: false })), usedOcr: false, warnings: [] };
}

/* ---------------- PDF ---------------- */
async function extractPdf(file: File, opts: { ocrLang: OcrLang; ocr: boolean; onProgress?: ExtractProgress; signal?: AbortSignal }): Promise<Extraction> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({
    data, enableXfa: false,
    cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/',
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    throw new ImportError(/password/i.test(msg) ? 'This PDF is password-protected. Remove the password and try again.' : `This PDF could not be opened (${msg}).`);
  }
  const warnings: string[] = [];
  const total = doc.numPages;
  if (total > LIMITS.maxPages) warnings.push(`Only the first ${LIMITS.maxPages} of ${total} pages were read.`);
  const n = Math.min(total, LIMITS.maxPages);
  const pages: ExtractedPage[] = [];
  let ocrCount = 0;
  for (let p = 1; p <= n; p++) {
    if (opts.signal?.aborted) throw new ImportError('Import cancelled.');
    opts.onProgress?.({ stage: 'Reading PDF text…', page: p, pages: n });
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let text = '';
    let lastY: number | null = null;
    for (const item of content.items as { str: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (typeof item.str !== 'string') continue;
      const y = item.transform?.[5] ?? null;
      if (lastY != null && y != null && Math.abs(y - lastY) > 2 && !text.endsWith('\n')) text += '\n';
      text += item.str;
      if (item.hasEOL) text += '\n';
      lastY = y;
    }
    text = text.replace(/[ \t]+\n/g, '\n');
    // Scanned page: no usable text layer -> OCR the rendered page.
    if (text.replace(/\s/g, '').length < 25 && opts.ocr) {
      if (ocrCount >= LIMITS.maxOcrPages) {
        if (ocrCount === LIMITS.maxOcrPages) warnings.push(`OCR was limited to ${LIMITS.maxOcrPages} scanned pages per import.`);
        ocrCount++;
        pages.push({ page: p, text, ocr: false });
        continue;
      }
      ocrCount++;
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const r = await ocrOrCancel(canvas, opts, (f) => opts.onProgress?.({ stage: 'Reading scanned page (OCR)…', page: p, pages: n, fraction: f }));
      canvas.width = canvas.height = 0;
      pages.push({ page: p, text: r.text, ocr: true, ocrConfidence: r.confidence });
    } else {
      pages.push({ page: p, text, ocr: false });
    }
    page.cleanup();
  }
  await task.destroy();
  const usedOcr = pages.some((p) => p.ocr);
  if (!opts.ocr && pages.every((p) => p.text.replace(/\s/g, '').length < 25)) warnings.push('This PDF seems to be scanned images. Turn on OCR to read it.');
  if (usedOcr && pages.some((p) => p.ocr && (p.ocrConfidence ?? 1) < 0.7)) warnings.push('Some scanned pages had low OCR confidence; check them carefully.');
  return { kind: 'pdf', pages, usedOcr, warnings };
}

/* ---------------- ZIP helpers ---------------- */
async function openZip(file: File): Promise<JSZipType> {
  const JSZip = (await import('jszip')).default;
  try {
    return await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new ImportError('This Office file is damaged or not a real DOCX/PPTX file.');
  }
}
async function readZipText(zip: JSZipType, path: string): Promise<string | null> {
  const f = zip.file(path);
  if (!f) return null;
  const size = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  if (size != null && size > LIMITS.maxZipEntryBytes) throw new ImportError('The document contains an unusually large part and was not opened (possible zip bomb).');
  return f.async('string');
}
async function readZipBlob(zip: JSZipType, path: string): Promise<Blob | null> {
  const f = zip.file(path);
  if (!f) return null;
  const size = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  if (size != null && size > LIMITS.maxBytes.image) return null;
  return f.async('blob');
}
function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ImportError('The document XML could not be read.');
  return doc;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const wAttr = (el: Element | null | undefined, name: string) => el?.getAttributeNS(W, name) ?? el?.getAttribute(`w:${name}`) ?? null;

/* ---------------- DOCX ---------------- */
interface NumLevel { fmt: string; text: string; start: number }

function formatNum(n: number, fmt: string): string {
  const letters = (k: number) => { let s = ''; k--; do { s = String.fromCharCode(97 + (k % 26)) + s; k = Math.floor(k / 26) - 1; } while (k >= 0); return s; };
  const roman = (k: number) => { const r: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, t] of r) while (k >= v) { s += t; k -= v; } return s; };
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'bullet': return '•';
    case 'none': return '';
    default: return String(n);
  }
}

export function docxToPages(documentXml: string, numberingXml: string | null): string[] {
  const doc = parseXml(documentXml);
  const levels = new Map<string, Map<number, NumLevel>>();
  if (numberingXml) {
    const nd = parseXml(numberingXml);
    const abstract = new Map<string, Map<number, NumLevel>>();
    for (const an of Array.from(nd.getElementsByTagNameNS(W, 'abstractNum'))) {
      const m = new Map<number, NumLevel>();
      for (const lvl of Array.from(an.getElementsByTagNameNS(W, 'lvl'))) {
        m.set(Number(wAttr(lvl, 'ilvl') ?? 0), {
          fmt: wAttr(lvl.getElementsByTagNameNS(W, 'numFmt')[0], 'val') ?? 'decimal',
          text: wAttr(lvl.getElementsByTagNameNS(W, 'lvlText')[0], 'val') ?? '%1.',
          start: Number(wAttr(lvl.getElementsByTagNameNS(W, 'start')[0], 'val') ?? 1),
        });
      }
      abstract.set(wAttr(an, 'abstractNumId') ?? '', m);
    }
    for (const num of Array.from(nd.getElementsByTagNameNS(W, 'num'))) {
      const absId = wAttr(num.getElementsByTagNameNS(W, 'abstractNumId')[0], 'val') ?? '';
      const m = abstract.get(absId);
      if (m) levels.set(wAttr(num, 'numId') ?? '', m);
    }
  }
  const counters = new Map<string, number[]>();
  const pages: string[] = [''];
  const body = doc.getElementsByTagNameNS(W, 'body')[0] ?? doc.documentElement;
  for (const p of Array.from(body.getElementsByTagNameNS(W, 'p'))) {
    let line = '';
    const numPr = p.getElementsByTagNameNS(W, 'numPr')[0];
    if (numPr) {
      const numId = wAttr(numPr.getElementsByTagNameNS(W, 'numId')[0], 'val') ?? '';
      const ilvl = Number(wAttr(numPr.getElementsByTagNameNS(W, 'ilvl')[0], 'val') ?? 0);
      const lv = levels.get(numId);
      if (lv && numId !== '0') {
        const c = counters.get(numId) ?? [];
        for (let k = 0; k <= ilvl; k++) if (c[k] == null) c[k] = (lv.get(k)?.start ?? 1) - 1;
        c[ilvl] += 1;
        c.length = ilvl + 1; // reset deeper levels
        counters.set(numId, c);
        const def = lv.get(ilvl);
        if (def) line += def.text.replace(/%(\d)/g, (_, d) => formatNum(c[Number(d) - 1] ?? 1, lv.get(Number(d) - 1)?.fmt ?? 'decimal')) + ' ';
      }
    }
    const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode() as Element | null;
    let pageBreakAfter = false;
    while (node) {
      if (node.namespaceURI === W) {
        if (node.localName === 't') line += node.textContent ?? '';
        else if (node.localName === 'tab') line += '\t';
        else if (node.localName === 'br') { if (wAttr(node, 'type') === 'page') pageBreakAfter = true; else line += '\n'; }
        else if (node.localName === 'lastRenderedPageBreak' && line.trim()) pageBreakAfter = true;
      }
      node = walker.nextNode() as Element | null;
    }
    pages[pages.length - 1] += line + '\n';
    if (pageBreakAfter) pages.push('');
  }
  return pages.filter((t, i) => t.trim() || i === 0);
}

async function extractDocx(file: File, opts: { ocrLang: OcrLang; ocr: boolean; onProgress?: ExtractProgress }): Promise<Extraction> {
  opts.onProgress?.({ stage: 'Reading Word document…' });
  const zip = await openZip(file);
  const xml = await readZipText(zip, 'word/document.xml');
  if (!xml) throw new ImportError('This is not a Word (.docx) document.');
  const texts = docxToPages(xml, await readZipText(zip, 'word/numbering.xml'));
  const pages: ExtractedPage[] = texts.map((t, i) => ({ page: i + 1, text: t, ocr: false }));
  const warnings: string[] = [];
  let usedOcr = false;
  const total = texts.join('').replace(/\s/g, '').length;
  const media = Object.keys(zip.files).filter((n) => /^word\/media\/.+\.(png|jpe?g)$/i.test(n)).sort();
  if (total < 100 && media.length) {
    if (!opts.ocr) warnings.push('This document is mostly images. Turn on OCR to read them.');
    else {
      for (const [i, m] of media.slice(0, LIMITS.maxOcrPages).entries()) {
        const blob = await readZipBlob(zip, m);
        if (!blob) continue;
        const r = await ocrImage(blob, opts.ocrLang, (f) => opts.onProgress?.({ stage: 'Reading images in document (OCR)…', page: i + 1, pages: media.length, fraction: f }));
        pages.push({ page: pages.length + 1, text: r.text, ocr: true, ocrConfidence: r.confidence });
        usedOcr = true;
      }
    }
  }
  warnings.push('Word files have no fixed pages; page numbers follow the page breaks saved in the file and may differ from print.');
  return { kind: 'docx', pages, usedOcr, warnings };
}

/* ---------------- PPTX ---------------- */
async function extractPptx(file: File, opts: { ocrLang: OcrLang; ocr: boolean; onProgress?: ExtractProgress }): Promise<Extraction> {
  const zip = await openZip(file);
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  if (!slides.length) throw new ImportError('This is not a PowerPoint (.pptx) file or it has no slides.');
  const pages: ExtractedPage[] = [];
  const warnings: string[] = [];
  let ocrCount = 0;
  for (const [i, path] of slides.slice(0, LIMITS.maxPages).entries()) {
    opts.onProgress?.({ stage: 'Reading slides…', page: i + 1, pages: slides.length });
    const doc = parseXml((await readZipText(zip, path))!);
    const paras = Array.from(doc.getElementsByTagNameNS(A, 'p')).map((p) => {
      let s = '';
      for (const el of Array.from(p.getElementsByTagNameNS(A, '*'))) {
        if (el.localName === 't') s += el.textContent ?? '';
        else if (el.localName === 'br') s += '\n';
      }
      return s;
    });
    // Speaker notes often hold answers/explanations in reviewers.
    const notesXml = await readZipText(zip, path.replace('slides/slide', 'notesSlides/notesSlide'));
    let notes = '';
    if (notesXml) notes = Array.from(parseXml(notesXml).getElementsByTagNameNS(A, 't')).map((t) => t.textContent).join(' ').replace(/\s+/g, ' ').trim();
    let text = paras.join('\n') + (notes ? `\nNotes: ${notes}` : '');
    let ocr = false;
    let ocrConfidence: number | undefined;
    if (paras.join('').replace(/\s/g, '').length < 20 && opts.ocr && ocrCount < LIMITS.maxOcrPages) {
      const rels = await readZipText(zip, path.replace('slides/slide', 'slides/_rels/slide') + '.rels');
      const targets = rels ? Array.from(parseXml(rels).getElementsByTagName('Relationship')).filter((r) => /\/image$/.test(r.getAttribute('Type') ?? '')).map((r) => 'ppt/' + (r.getAttribute('Target') ?? '').replace(/^\.\.\//, '')) : [];
      for (const t of targets.slice(0, 3)) {
        const blob = await readZipBlob(zip, t);
        if (!blob || !/\.(png|jpe?g)$/i.test(t)) continue;
        ocrCount++;
        const r = await ocrImage(blob, opts.ocrLang, (f) => opts.onProgress?.({ stage: 'Reading slide images (OCR)…', page: i + 1, pages: slides.length, fraction: f }));
        text += '\n' + r.text;
        ocr = true;
        ocrConfidence = Math.min(ocrConfidence ?? 1, r.confidence);
      }
    }
    pages.push({ page: i + 1, text, ocr, ocrConfidence });
  }
  if (slides.length > LIMITS.maxPages) warnings.push(`Only the first ${LIMITS.maxPages} slides were read.`);
  return { kind: 'pptx', pages, usedOcr: pages.some((p) => p.ocr), warnings };
}
