// Voice preview: records one Story Library entry (pin line and full story) in every app language with the same natural
// voice and pronunciation rules as the build, so Ben can hear it before it goes live. Nothing is published or cached.
// Usage: GOOGLE_TTS_KEY=... node scripts/voice-preview.mjs <library key> <out folder>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_LANGS, loadSpeech, speakable, pickVoices, synth } from './voice.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [key, out] = process.argv.slice(2);
const apiKey = process.env.GOOGLE_TTS_KEY;
if (!key || !out || !apiKey) { console.error('usage: GOOGLE_TTS_KEY=... node scripts/voice-preview.mjs <key> <out>'); process.exit(1); }
loadSpeech(ROOT);
const entry = JSON.parse(fs.readFileSync(path.join(ROOT, 'library', 'places', key + '.json'), 'utf8'));
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'voice.json'), 'utf8'));
const pin = ((entry.pins && entry.pins.bikeon) || [])[0] || {};
const en = [pin.name, pin.text, ...(entry.story || [])].filter(Boolean);
const notes = [];
const voices = await pickVoices(apiKey, cfg.voice || 'Aoede', notes);
const NAMES = { en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', zh: '中文', ja: '日本語', ko: '한국어' };
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
let html = '', chars = 0;
for (const l of Object.keys(VOICE_LANGS)) {
  const i18n = l === 'en' ? {} : JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'i18n', l + '.json'), 'utf8'));
  if (!voices[l]) { notes.push(`no voice for ${l}`); continue; }
  fs.mkdirSync(path.join(out, l), { recursive: true });
  html += `<section><h2>${NAMES[l]}</h2>`;
  for (let i = 0; i < en.length; i++) {
    const text = l === 'en' ? en[i] : (i18n[en[i]] || en[i]);
    const spoken = speakable(l, text); chars += spoken.length;
    const audio = await synth(spoken, Object.assign({ lang: l }, voices[l]), apiKey);
    const f = `${l}/${String(i).padStart(2, '0')}.mp3`;
    fs.writeFileSync(path.join(out, f), audio);
    html += `<div class="row"><p${i === 0 ? ' class="name"' : ''}>${esc(text)}</p><audio controls preload="none" src="${f}"></audio></div>`;
    console.log(l, i, spoken.length, 'chars');
  }
  html += '</section>';
}
fs.writeFileSync(path.join(out, 'body.html'), html);
fs.writeFileSync(path.join(out, 'notes.json'), JSON.stringify({ key, chars, voices, notes }, null, 1));
console.log('done', chars, 'characters', notes);
