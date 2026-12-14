#!/usr/bin/env node
/**
 * Re-checks HIMMEL's verse library (src/ai/verses.ts) against the publisher's text.
 *
 *   1. Download https://ebible.org/Scriptures/engwebp_vpl.zip (World English Bible, public domain)
 *      and unzip it into an empty folder.
 *   2. node scripts/check-verses.mjs <that folder>/engwebp_vpl.txt
 *
 * Every verse's `source` must equal the published line exactly, and every `shown` part must be a
 * contiguous part of it. Exit code 1 on any difference.
 */
import { readFileSync } from 'node:fs';
import { PASSAGES } from '../src/ai/verses.ts';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/check-verses.mjs <path to engwebp_vpl.txt>');
  process.exit(2);
}
const lines = new Map();
for (const l of readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
  const m = /^(\S+) (\d+):(\d+) (.*)$/.exec(l);
  if (m) lines.set(`${m[1]} ${m[2]}:${m[3]}`, m[4].trim());
}
let bad = 0;
let n = 0;
for (const p of PASSAGES) {
  for (const v of p.verses) {
    n++;
    const key = `${p.book} ${p.chapter}:${v.v}`;
    const published = lines.get(key);
    if (published !== v.source) {
      bad++;
      console.log(`DIFFERENT ${p.ref} (${key})\n  library:   ${v.source}\n  published: ${published ?? '(missing)'}`);
    }
    if (!v.source.includes(v.shown)) {
      bad++;
      console.log(`NOT A PART ${p.ref} (${key}): "${v.shown}"`);
    }
  }
}
console.log(`${PASSAGES.length} passages, ${n} verses checked against ${file}: ${bad ? `${bad} problem(s)` : 'all match'}`);
process.exit(bad ? 1 : 0);
