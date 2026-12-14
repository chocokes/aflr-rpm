#!/usr/bin/env node
/**
 * Measures what a voice actually sounds like (median speaking pitch) instead of trusting its
 * name or a documentation table.
 *
 *   node scripts/voice-check.mjs --file a.wav [b.wav …]      measure local WAV recordings
 *   node scripts/voice-check.mjs --groq [voice …]            request a sample sentence from the
 *        cloud voice the server would use (GROQ_API_KEY; GROQ_TTS_MODEL defaults to
 *        canopylabs/orpheus-v1-english) for each voice (default: austin daniel troy) and measure it
 *
 * Exit code 1 when any measured voice is not in the typical adult male speaking range.
 * The estimator is the same one the app uses (src/lib/pitch.ts).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describePitch, measureRecording } from '../src/lib/pitch.ts';

const SAMPLE = "Hi Anne! I'm Himmel, your study companion. Kaya mo 'yan. Let's review test-retest reliability together.";

/** Decodes a PCM WAV (8/16/24/32-bit integer or 32-bit float) into mono Float32 samples. */
export function decodeWav(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let o = 12;
  let fmt = null;
  while (o + 8 <= buf.length) {
    const id = tag(o);
    let size = dv.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      fmt = { format: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
      if (fmt.format === 0xfffe) fmt.format = dv.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV data before fmt chunk');
      // Streamed WAVs may carry a placeholder size; clamp to the buffer.
      if (size === 0 || size === 0xffffffff || body + size > buf.length) size = buf.length - body;
      const bytes = fmt.bits / 8;
      const frames = Math.floor(size / (bytes * fmt.channels));
      const out = new Float32Array(frames);
      for (let f = 0; f < frames; f++) {
        let acc = 0;
        for (let ch = 0; ch < fmt.channels; ch++) {
          const p = body + (f * fmt.channels + ch) * bytes;
          let v;
          if (fmt.format === 3 && fmt.bits === 32) v = dv.getFloat32(p, true);
          else if (fmt.bits === 16) v = dv.getInt16(p, true) / 32768;
          else if (fmt.bits === 24) { const x = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16); v = ((x << 8) >> 8) / 8388608; }
          else if (fmt.bits === 32) v = dv.getInt32(p, true) / 2147483648;
          else if (fmt.bits === 8) v = (buf[p] - 128) / 128;
          else throw new Error(`Unsupported WAV sample size ${fmt.bits}`);
          acc += v;
        }
        out[f] = acc / fmt.channels;
      }
      return { samples: out, sampleRate: fmt.rate };
    }
    o = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

function report(label, buf) {
  const { samples, sampleRate } = decodeWav(buf);
  const m = measureRecording(samples, sampleRate);
  const secs = (samples.length / sampleRate).toFixed(1);
  if (m.medianHz === null) {
    console.log(`${label}: no voiced speech found (${secs} s)`);
    return false;
  }
  const d = describePitch(m.medianHz);
  console.log(`${label}: median pitch ${m.medianHz.toFixed(0)} Hz over ${m.voicedFrames} voiced frames (${secs} s) — ${d.text}`);
  return d.band === 'male';
}

const args = process.argv.slice(2);
let ok = true;
if (args[0] === '--file') {
  for (const f of args.slice(1)) ok = report(f, readFileSync(f)) && ok;
} else if (args[0] === '--groq') {
  const key = process.env.GROQ_API_KEY;
  if (!key) { console.error('Set GROQ_API_KEY.'); process.exit(2); }
  const model = process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english';
  const voices = args.slice(1).length ? args.slice(1) : ['austin', 'daniel', 'troy'];
  const outDir = process.env.VOICE_CHECK_DIR;
  if (outDir) mkdirSync(outDir, { recursive: true });
  for (const voice of voices) {
    const res = await fetch('https://api.groq.com/openai/v1/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, voice, input: SAMPLE, response_format: 'wav' }),
    });
    if (!res.ok) {
      const text = await res.text();
      const code = /model_terms_required|terms acceptance/i.test(text) ? 'TERMS_REQUIRED (an org admin must accept the model terms in the Groq console)' : `HTTP ${res.status}`;
      console.log(`${model} / ${voice}: not measured — ${code}`);
      ok = false;
      continue;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (outDir) writeFileSync(join(outDir, `${voice}.wav`), buf);
    ok = report(`${model} / ${voice}`, buf) && ok;
  }
} else {
  console.log('Usage: node scripts/voice-check.mjs --file a.wav [b.wav …] | --groq [voice …]');
  process.exit(2);
}
process.exit(ok ? 0 : 1);
