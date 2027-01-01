/* Aster TTS — PWA teks-ke-suara, 3 mesin.
   1) Arbo Nano Sam v3 Plus (ultra ringan utama, bawaan HP, default):
      runtime WASM + G2P terbundel di vendor/arbo/ (MIT), model .pdn
      2,69 MB br11 (cold 2,79 MB) diunduh sekali ke IndexedDB (cache
      bawaan runtime Arbo), lalu offline. Bilingual id/en, 24 kHz.
   2) Tutur ArboTTS Nina v3.0 (wanita) / Omar v3.1 (pria): VITS Piper
      bilingual id/en 22,05 kHz, 23,66M param/suara, FP32 60,57 MB/suara
      via ONNX Runtime Web (INT8 19,3 MB/suara di MCP lokal), Apache-2.0.
      UTMOS Nina 3,652 / Omar 3,241 (klaim upstream).
   3) Supertonic 3 Plus: ONNX INT8 139 MiB via ONNX Runtime Web, 99M
      parameter, 31 bahasa termasuk Indonesia, 10 suara preset
      F1–F5/M1–M5, tag emosi <laugh>/<breath>/<sigh>. Model diunduh
      sekali ke Cache Storage, lalu offline. OpenRAIL-M.
   Cadangan online edge-tts (/api/edge-tts lokal) HANYA bila model mesin
   terpilih belum terunduh, selalu dilabeli jelas.
   Semua hasil dilabeli "Audio hasil AI" (UI, nama berkas, metadata WAV).
   Kode: MIT. */

const MODEL_CACHE = 'aster-tts-model-v1';
const SETTINGS_KEY = 'aster-tts-settings-v1';
const HISTORY_KEY = 'aster-tts-history-v1';
const SAMPLE_RATE = 44100; // Supertonic
const LATENT_DIM = 144;
const CHUNK_SIZE = 3072; // sampel per frame latent (Supertonic)
const MAX_CHUNK_CHARS = 300;
const SILENCE_SECONDS = 0.3;
const EDGE_FALLBACK_LABEL = 'Cadangan online edge-tts (model belum terunduh)';
const AI_LABEL = 'Audio hasil AI';

/* ---------- Arbo ---------- */
const ARBO_MODEL_URL =
  'https://huggingface.co/arbo-team/arbo-nano-sam-24k/resolve/main/arbo_nano_sam_plus_int8.pdn';
const ARBO_CACHE_KEY = 'sam_v3_3_plus:' + ARBO_MODEL_URL;
const ARBO_CACHE_DB = 'ArboTTS_Cache_v6'; // sama dengan CACHE_DB_NAME runtime vendor
const ARBO_WASM_URL = 'vendor/arbo/wasm/arbo_wasm_simd128.wasm';
const ARBO_WASM_RELAXED_URL = 'vendor/arbo/wasm/arbo_wasm_relaxed.wasm';
const ARBO_SAMPLE_RATE = 24000;

/* ---------- Tutur Nina/Omar ---------- */
const TUTUR_SAMPLE_RATE = 22050;
const TUTUR_VOICES = {
  nina: { label: 'Nina v3.0', gender: 'Wanita', utmos: '3,652',
    file: 'arbotts_v3_nina_fp32.onnx',
    url: 'https://huggingface.co/arbo-team/arbotts-nina-v3/resolve/main/arbotts_v3_nina_fp32.onnx',
    jsonUrl: 'https://huggingface.co/arbo-team/arbotts-nina-v3/resolve/main/arbotts_v3_nina_fp32.onnx.json' },
  omar: { label: 'Omar v3.1', gender: 'Pria', utmos: '3,241',
    file: 'arbotts_v3_omar_fp32.onnx',
    url: 'https://huggingface.co/arbo-team/arbotts-omar-v3/resolve/main/arbotts_v3_omar_fp32.onnx',
    jsonUrl: 'https://huggingface.co/arbo-team/arbotts-omar-v3/resolve/main/arbotts_v3_omar_fp32.onnx.json' },
};
function tuturFiles(voice) {
  const v = TUTUR_VOICES[voice];
  return [
    { id: 'tutur_' + voice, label: 'Model ' + v.label, file: v.file, url: v.url },
    { id: 'tutur_' + voice + '_json', label: 'Konfigurasi ' + v.label, file: v.file + '.json', url: v.jsonUrl },
  ];
}

/* ---------- Supertonic 3 Plus ---------- */
const SHERPA_BASE =
  'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/main/';
const SUPERTONE_BASE =
  'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/main/';

const CORE_FILES = [
  { id: 'duration_predictor', label: 'Prediktor durasi', file: 'duration_predictor.int8.onnx', url: SHERPA_BASE + 'duration_predictor.int8.onnx' },
  { id: 'text_encoder', label: 'Encoder teks', file: 'text_encoder.int8.onnx', url: SHERPA_BASE + 'text_encoder.int8.onnx' },
  { id: 'vector_estimator', label: 'Estimator vektor', file: 'vector_estimator.int8.onnx', url: SHERPA_BASE + 'vector_estimator.int8.onnx' },
  { id: 'vocoder', label: 'Vocoder', file: 'vocoder.int8.onnx', url: SHERPA_BASE + 'vocoder.int8.onnx' },
  { id: 'tts_json', label: 'Konfigurasi model', file: 'tts.json', url: SHERPA_BASE + 'tts.json' },
  { id: 'unicode_indexer', label: 'Indeks unicode', file: 'unicode_indexer.json', url: SUPERTONE_BASE + 'onnx/unicode_indexer.json' },
];

function voiceFile(voice) {
  return {
    id: 'voice_' + voice,
    label: 'Suara ' + voice,
    file: voice + '.json',
    url: SUPERTONE_BASE + 'voice_styles/' + voice + '.json',
  };
}

const VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];

// 31 kode bahasa Supertonic.
const LANGUAGES = [
  ['id', 'Indonesia'], ['en', 'Inggris'], ['ko', 'Korea'], ['ja', 'Jepang'],
  ['ar', 'Arab'], ['bg', 'Bulgaria'], ['cs', 'Ceko'], ['da', 'Denmark'],
  ['de', 'Jerman'], ['el', 'Yunani'], ['es', 'Spanyol'], ['et', 'Estonia'],
  ['fi', 'Finlandia'], ['fr', 'Prancis'], ['hi', 'Hindi'], ['hr', 'Kroasia'],
  ['hu', 'Hungaria'], ['it', 'Italia'], ['lt', 'Lituania'], ['lv', 'Latvia'],
  ['nl', 'Belanda'], ['pl', 'Polandia'], ['pt', 'Portugis'], ['ro', 'Rumania'],
  ['ru', 'Rusia'], ['sk', 'Slowakia'], ['sl', 'Slovenia'], ['sv', 'Swedia'],
  ['tr', 'Turki'], ['uk', 'Ukraina'], ['vi', 'Vietnam'],
];

const ENGINES = {
  arbo: {
    name: 'Arbo Nano Sam v3 Plus',
    title: 'Arbo Nano Sam v3 Plus — Ultra ringan utama, bawaan HP',
    detail: 'Bilingual Indonesia–Inggris 24 kHz, 4,64M parameter, unduhan .pdn 2,69 MB br11 (cold 2,79 MB; terukur 4,79 MB tanpa kompresi brotli dari Hugging Face). ' +
      'UTMOS 3,202, WASM 58,8× real-time, TTFA 35,8 ms (klaim upstream). Sekali unduh, jalan offline di HP.',
    textHint: 'Arbo mendukung bahasa Indonesia dan Inggris. Teks panjang dipotong otomatis per kalimat (maks 512 token per potong).',
  },
  tutur: {
    name: 'ArboTTS Tutur Nina/Omar v3',
    title: 'Tutur — Nina v3.0 (wanita) & Omar v3.1 (pria)',
    detail: 'VITS bilingual Indonesia–Inggris 22,05 kHz, 23,66M parameter per suara, Apache-2.0. ' +
      'UTMOS Nina 3,652 / Omar 3,241 (klaim upstream). Unduhan FP32 60,57 MB hanya suara terpilih; ' +
      'versi INT8 19,3 MB/suara dipakai MCP lokal. Sekali unduh, jalan offline.',
    textHint: 'Tutur mendukung bahasa Indonesia dan Inggris. Teks panjang dipotong otomatis per kalimat.',
  },
  supertonic: {
    name: 'Supertonic 3 Plus',
    title: 'Supertonic 3 Plus — 31 bahasa, 10 suara preset',
    detail: '99M parameter, ONNX INT8 139 MiB, 31 bahasa termasuk Indonesia, 10 suara F1–F5/M1–M5, ' +
      'tag emosi <laugh>/<breath>/<sigh>. Atur suara & emosi di bagian “Suara & Emosi” di bawah. Sekali unduh, jalan offline di perangkat. Lisensi OpenRAIL-M.',
    textHint: 'Tag emosi bekerja pada Supertonic. Teks di atas 300 karakter diproses per kalimat dengan jeda 0,3 detik.',
  },
};

/* ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);
const els = {
  engineGrid: $('engineGrid'), engineDetail: $('engineDetail'),
  text: $('textInput'), charCount: $('charCount'), chunkHint: $('chunkHint'),
  textHint: $('textHint'),
  panelArbo: $('panel-arbo'), panelTutur: $('panel-tutur'), panelSupertonic: $('panel-supertonic'),
  arboLang: $('arboLang'), tuturLang: $('tuturLang'), tuturVoiceSeg: $('tuturVoiceSeg'),
  voiceGrid: $('voiceGrid'), lang: $('langSelect'), qualitySeg: $('qualitySeg'),
  suaraEmosiCard: $('suaraEmosiCard'), presetTestText: $('presetTestText'),
  playBtn: $('playBtn'), playLabel: $('playLabel'),
  status: $('status'), synthBar: $('synthBar'), synthBarFill: $('synthBarFill'),
  player: $('player'), aiLabel: $('aiLabel'), aiLabelText: $('aiLabelText'),
  dlWav: $('dlWav'), dlMp3: $('dlMp3'), mp3Hint: $('mp3Hint'),
  modelPill: $('modelPill'), modelPillText: $('modelPillText'),
  arboModelDesc: $('arboModelDesc'), arboFileList: $('arboFileList'),
  downloadArboBtn: $('downloadArboBtn'), downloadArboLabel: $('downloadArboLabel'),
  deleteArboBtn: $('deleteArboBtn'),
  tuturModelDesc: $('tuturModelDesc'), tuturFileList: $('tuturFileList'),
  downloadTuturBtn: $('downloadTuturBtn'), downloadTuturLabel: $('downloadTuturLabel'),
  deleteTuturBtn: $('deleteTuturBtn'),
  modelDesc: $('modelDesc'), fileList: $('fileList'),
  downloadModelBtn: $('downloadModelBtn'), downloadModelLabel: $('downloadModelLabel'),
  deleteModelBtn: $('deleteModelBtn'),
  gemmaStatus: $('gemmaStatus'), downloadGemmaBtn: $('downloadGemmaBtn'),
  downloadGemmaLabel: $('downloadGemmaLabel'), deleteGemmaBtn: $('deleteGemmaBtn'),
  historyList: $('historyList'), clearHistoryBtn: $('clearHistoryBtn'),
  installBtn: $('installBtn'),
};

/* ---------- State ---------- */
const state = {
  engine: 'arbo', // default Arbo
  arboLang: 'id', tuturVoice: 'nina', tuturLang: 'id',
  voice: 'F1', lang: 'id', totalStep: 8,
  speed: 1,
  busy: false, downloading: false, downloadingArbo: false, downloadingTutur: false,
  audio: null, // { samples, sampleRate, blob, url, text, engineLabel }
  mp3Supported: null,
};

let sessionsPromise = null;   // Supertonic
let indexerCache = null;
const styleCache = new Map();
let arboRuntimePromise = null; // Arbo
let arboG2pPromise = null;
const tuturSessions = new Map(); // voice -> Promise<{session,cfg}>

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (!s) return;
    if (ENGINES[s.engine]) state.engine = s.engine;
    if (['id', 'en'].includes(s.arboLang)) state.arboLang = s.arboLang;
    if (TUTUR_VOICES[s.tuturVoice]) state.tuturVoice = s.tuturVoice;
    if (['id', 'en'].includes(s.tuturLang)) state.tuturLang = s.tuturLang;
    if (VOICES.includes(s.voice)) state.voice = s.voice;
    if (LANGUAGES.some(([c]) => c === s.lang)) state.lang = s.lang;
    if (typeof s.speed === 'number') state.speed = Math.min(1.4, Math.max(0.7, s.speed));
    if ([5, 8, 12].includes(s.totalStep)) state.totalStep = s.totalStep;
    if (typeof s.text === 'string') els.text.value = s.text;
  } catch (_) { /* abaikan pengaturan rusak */ }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      engine: state.engine, arboLang: state.arboLang, tuturVoice: state.tuturVoice, tuturLang: state.tuturLang,
      voice: state.voice, lang: state.lang, speed: state.speed,
      totalStep: state.totalStep,
      text: els.text.value,
    }));
  } catch (_) { /* penyimpanan penuh/diblokir: abaikan */ }
}

/* ---------- UI helpers ---------- */
function setStatus(msg, kind) {
  els.status.textContent = msg;
  els.status.className = 'status' + (kind ? ' ' + kind : '');
}

function setSynthProgress(fraction) {
  if (fraction == null) {
    els.synthBar.classList.remove('show');
    els.synthBarFill.style.width = '0%';
    return;
  }
  els.synthBar.classList.add('show');
  els.synthBarFill.style.width = Math.round(Math.min(1, Math.max(0, fraction)) * 100) + '%';
}

function fmtSpeed(v) {
  return v.toFixed(2).replace('.', ',') + '×';
}

function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
}

function updateCharCount() {
  const n = els.text.value.length;
  els.charCount.textContent = n.toLocaleString('id-ID') + ' karakter';
  els.chunkHint.textContent =
    state.engine === 'supertonic' && n > MAX_CHUNK_CHARS
      ? 'Diproses per kalimat (' + splitChunks(els.text.value, state.lang).length + ' bagian)'
      : '';
}

function setEstate(engine, text, cls) {
  const el = $('estate-' + engine);
  if (!el) return;
  el.className = 'estate' + (cls ? ' ' + cls : '');
  el.querySelector('span:last-child').textContent = text;
}

function setPill(text, cls) {
  els.modelPill.classList.remove('ready', 'off');
  if (cls) els.modelPill.classList.add(cls);
  els.modelPillText.textContent = text;
}

/* ---------- Pemilih mesin ---------- */
function selectEngine(engine) {
  if (!ENGINES[engine]) return;
  state.engine = engine;
  for (const btn of els.engineGrid.querySelectorAll('.engine')) {
    btn.setAttribute('aria-checked', String(btn.dataset.engine === engine));
  }
  const info = ENGINES[engine];
  els.engineDetail.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = info.title;
  const p = document.createElement('p');
  p.textContent = info.detail;
  els.engineDetail.append(b, p);
  els.panelArbo.classList.toggle('hidden', engine !== 'arbo');
  els.panelTutur.classList.toggle('hidden', engine !== 'tutur');
  els.panelSupertonic.classList.toggle('hidden', engine !== 'supertonic');
  els.suaraEmosiCard.classList.toggle('hidden', engine !== 'supertonic');
  els.textHint.textContent = info.textHint;
  updateCharCount();
  saveSettings();
  refreshEngineStatus();
}

/* ---------- Bangun kontrol ---------- */
function buildVoices() {
  els.voiceGrid.innerHTML = '';
  for (const v of VOICES) {
    const cell = document.createElement('div');
    cell.className = 'voice-cell';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'voice';
    b.dataset.voice = v;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(v === state.voice));
    b.setAttribute('aria-label', 'Suara ' + v + (v[0] === 'F' ? ' (wanita)' : ' (pria)'));
    b.innerHTML = '<b>' + v + '</b><span>' + (v[0] === 'F' ? 'Wanita' : 'Pria') + '</span>';
    b.addEventListener('click', () => {
      state.voice = v;
      for (const el of els.voiceGrid.querySelectorAll('.voice')) {
        el.setAttribute('aria-checked', String(el.dataset.voice === v));
      }
      saveSettings();
      refreshEngineStatus();
    });
    const test = document.createElement('button');
    test.type = 'button';
    test.className = 'voice-test';
    test.dataset.testVoice = v;
    test.setAttribute('aria-label', 'Uji baca contoh dengan suara ' + v);
    test.innerHTML =
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M8 5.14v13.72c0 .8.87 1.3 1.56.88l10.5-6.86a1.04 1.04 0 0 0 0-1.76L9.56 4.26A1.03 1.03 0 0 0 8 5.14z"/></svg>Uji';
    test.addEventListener('click', () => testPreset(v));
    cell.append(b, test);
    els.voiceGrid.appendChild(cell);
  }
}

/* Uji baca teks contoh dengan satu preset Supertonic 3 Plus. */
async function testPreset(voice) {
  if (state.busy) return;
  state.voice = voice;
  for (const el of els.voiceGrid.querySelectorAll('.voice')) {
    el.setAttribute('aria-checked', String(el.dataset.voice === voice));
  }
  saveSettings();
  refreshEngineStatus();
  const sample = (els.presetTestText.value || '').trim() ||
    'Halo! Ini contoh suara preset ' + voice + ' di Aster TTS.';
  await play({ textOverride: sample, skipHistory: true });
}

function fillLangSelect(select, langs, value) {
  select.innerHTML = '';
  for (const [code, name] of langs) {
    const o = document.createElement('option');
    o.value = code;
    o.textContent = name + ' (' + code + ')';
    select.appendChild(o);
  }
  if (langs.some(([c]) => c === value)) select.value = value;
  return select.value;
}

function buildSeg(segEl, attr, value, onPick) {
  for (const btn of segEl.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(String(btn.dataset[attr]) === String(value)));
    if (btn.dataset.bound) continue;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      for (const b of segEl.querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-pressed', 'true');
      onPick(btn.dataset[attr]);
      saveSettings();
    });
  }
}

function syncSpeedControls() {
  document.querySelectorAll('[data-speed]').forEach((input) => {
    input.value = String(state.speed);
  });
  document.querySelectorAll('[data-speed-val]').forEach((el) => {
    el.textContent = fmtSpeed(state.speed);
  });
}

function syncControls() {
  buildVoices();
  fillLangSelect(els.lang, LANGUAGES, state.lang);
  els.arboLang.value = state.arboLang;
  els.tuturLang.value = state.tuturLang;
  buildSeg(els.tuturVoiceSeg, 'tuturVoice', state.tuturVoice, (v) => { state.tuturVoice = v; refreshEngineStatus(); });
  syncSpeedControls();
  buildSeg(els.qualitySeg, 'step', state.totalStep, (v) => { state.totalStep = Number(v); });
  updateCharCount();
}

/* ================================================================
   MESIN 1 — ARBO NANO Sam v3 PLUS
   Runtime vendor: ArboWasmRuntime.load({modelUrl, wasmUrl,
   relaxedWasmUrl, cacheKey, moduleFactory, onProgress}) dan G2P
   initArboG2p(data, tokenizer) -> chunkTextForParadee + textToInputIds.
   Model .pdn di-cache runtime sendiri di IndexedDB ArboTTS_Cache_v6.
   ================================================================ */
function openArboCacheDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB tidak tersedia.')); return; }
    const req = indexedDB.open(ARBO_CACHE_DB, 1);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('models')) db.createObjectStore('models');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function arboModelCached() {
  try {
    const db = await openArboCacheDb();
    const buf = await new Promise((resolve) => {
      const tx = db.transaction('models', 'readonly');
      const req = tx.objectStore('models').get(ARBO_CACHE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
    return !!(buf && buf.byteLength > 0);
  } catch (_) {
    return false;
  }
}

async function loadArboG2p() {
  if (arboG2pPromise) return arboG2pPromise;
  arboG2pPromise = (async () => {
    const [{ initArboG2p }, dataRes, tokRes] = await Promise.all([
      import('./vendor/arbo/g2p/arbo_g2p.mjs'),
      fetch('vendor/arbo/g2p/arbo_g2p_data.json'),
      fetch('vendor/arbo/g2p/tokenizer.json'),
    ]);
    if (!dataRes.ok || !tokRes.ok) throw new Error('Data G2P Arbo gagal dimuat dari vendor/arbo/g2p/.');
    const [data, tokenizer] = await Promise.all([dataRes.json(), tokRes.json()]);
    return initArboG2p(data, tokenizer);
  })();
  try {
    return await arboG2pPromise;
  } catch (err) {
    arboG2pPromise = null;
    throw err;
  }
}

function arboProgressRow() {
  els.arboFileList.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'file';
  div.id = 'file-arbo_model';
  div.innerHTML =
    '<div class="row"><span class="name">Model Arbo · arbo_nano_sam_plus_int8.pdn</span>' +
    '<span class="pct">menunggu</span></div><div class="bar"><i></i></div>';
  els.arboFileList.appendChild(div);
  return div;
}

function setArboProgress(fraction, text, cls) {
  let row = $('file-arbo_model');
  if (!row) row = arboProgressRow();
  row.className = 'file' + (cls ? ' ' + cls : '');
  row.querySelector('.pct').textContent = text;
  row.querySelector('.bar i').style.width =
    Math.round(Math.min(1, Math.max(0, fraction)) * 100) + '%';
}

/* Muat runtime Arbo; mengunduh .pdn sekali (progress) bila belum ada di
   IndexedDB, sesudah itu dari cache. */
async function loadArboRuntime() {
  if (arboRuntimePromise) return arboRuntimePromise;
  arboRuntimePromise = (async () => {
    const [{ ArboWasmRuntime }, { createArboWasmModuleFactory }] = await Promise.all([
      import('./vendor/arbo/arbo_runtime.js'),
      import('./vendor/arbo/wasm/arbo_wasm_loader.mjs'),
    ]);
    const runtime = await ArboWasmRuntime.load({
      modelUrl: ARBO_MODEL_URL,
      wasmUrl: ARBO_WASM_URL,
      relaxedWasmUrl: ARBO_WASM_RELAXED_URL,
      cacheKey: ARBO_CACHE_KEY,
      sampleRate: ARBO_SAMPLE_RATE,
      maxTokens: 512,
      moduleFactory: createArboWasmModuleFactory(),
      onProgress: ({ loaded, total, pct, stage }) => {
        if (stage === 'cache') {
          setArboProgress(1, 'sudah tersimpan · ' + fmtBytes(loaded), 'done');
        } else if (stage === 'model') {
          setArboProgress(total > 0 ? loaded / total : 0,
            (total > 0 ? pct + '% · ' : '') + fmtBytes(loaded) +
            (total > 0 ? ' / ' + fmtBytes(total) : ''));
          setSynthProgress(total > 0 ? loaded / total : null);
        }
      },
    });
    setArboProgress(1, 'siap offline', 'done');
    return runtime;
  })();
  try {
    return await arboRuntimePromise;
  } catch (err) {
    arboRuntimePromise = null;
    throw err;
  }
}

async function downloadArboModel() {
  if (state.downloadingArbo) return;
  state.downloadingArbo = true;
  els.downloadArboBtn.disabled = true;
  arboProgressRow();
  try {
    const cached = await arboModelCached();
    setStatus(cached
      ? 'Model Arbo sudah tersimpan; memuat runtime WASM…'
      : 'Mengunduh model Arbo 2,69 MB sekali — sesudah ini bisa offline.');
    await Promise.all([loadArboRuntime(), loadArboG2p()]);
    setStatus('Arbo siap offline di perangkat ini.', 'ok');
  } catch (err) {
    console.error(err);
    setArboProgress(0, 'gagal', 'fail');
    setStatus('Unduhan Arbo gagal: ' + (err.message || err) +
      ' Periksa koneksi lalu coba lagi.', 'err');
  } finally {
    state.downloadingArbo = false;
    els.downloadArboBtn.disabled = false;
    refreshEngineStatus();
  }
}

async function synthesizeArbo(text, opts, onProgress) {
  const plain = text.replace(/<(?:laugh|breath|sigh)>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) throw new Error('Teks kosong.');
  setStatus('Menyiapkan Arbo (WASM di perangkat)…');
  const [runtime, g2p] = await Promise.all([loadArboRuntime(), loadArboG2p()]);
  const lang = opts.lang === 'en' ? 'en' : 'id';
  const chunks = g2p.chunkTextForParadee(plain, runtime.maxTokens || 512, lang);
  if (!chunks.length) throw new Error('Teks tidak menghasilkan fonem yang bisa dibacakan Arbo.');
  const idChunks = chunks
    .map((c) => g2p.textToInputIds(c, lang))
    .filter((ids) => ids.length > 0);
  if (!idChunks.length) throw new Error('Teks tidak menghasilkan fonem yang bisa dibacakan Arbo.');
  setStatus('Membuat suara Arbo di perangkat…');
  const result = await runtime.synthesizeStream(idChunks, {
    speed: opts.speed,
    gapScale: 1.0,
    leadKeepS: 0.025,
    onChunk: (_chunk, info) => {
      if (onProgress && info && info.total) {
        onProgress(Math.min(1, (info.index + 1) / info.total));
      }
    },
  });
  if (!result.audio || !result.audio.length) {
    throw new Error('Arbo mengembalikan audio kosong. Coba teks lain.');
  }
  return { samples: result.audio, sampleRate: runtime.sampleRate || ARBO_SAMPLE_RATE };
}

/* ================================================================
   MESIN 2 — TUTUR Nina/Omar (VITS Piper, ONNX Runtime Web)
   Model FP32 60,57 MB/suara di Cache Storage yang sama; G2P vendor
   Arbo (textToIpa) -> fonem Piper (BOS ^, pad _, EOS $).
   ================================================================ */
async function tuturReadiness(voice) {
  const cached = await cachedFileUrls();
  const files = tuturFiles(voice);
  const readyCount = files.filter((f) => cached.has(f.url)).length;
  return { ready: readyCount === files.length, readyCount, total: files.length };
}

async function downloadTuturModel() {
  if (state.downloadingTutur) return;
  const voice = state.tuturVoice;
  const info = TUTUR_VOICES[voice];
  state.downloadingTutur = true;
  els.downloadTuturBtn.disabled = true;
  const files = tuturFiles(voice);
  els.tuturFileList.innerHTML = '';
  for (const f of files) els.tuturFileList.appendChild(fileRow(f));
  try {
    setStatus('Mengunduh ' + info.label + ' 60,57 MB sekali — sesudah ini bisa offline. Jangan tutup halaman.');
    const cache = await openModelCache();
    for (const f of files) {
      try { await downloadFileToCache(cache, f, false); }
      catch (err) { setFileProgress(f, 0, 'gagal', 'fail'); throw err; }
    }
    tuturSessions.delete(voice);
    setStatus(info.label + ' siap offline di perangkat ini.', 'ok');
  } catch (err) {
    console.error(err);
    setStatus('Unduhan ' + info.label + ' gagal: ' + (err.message || err) +
      ' Periksa koneksi lalu coba lagi; berkas yang sudah tersimpan tidak diunduh ulang.', 'err');
  } finally {
    state.downloadingTutur = false;
    els.downloadTuturBtn.disabled = false;
    refreshEngineStatus();
  }
}

async function loadTutur(voice) {
  if (tuturSessions.has(voice)) return tuturSessions.get(voice);
  const promise = (async () => {
    configureOrt();
    const [modelFile, jsonFile] = tuturFiles(voice);
    const cache = await openModelCache();
    const modelRes = await cache.match(modelFile.url);
    const jsonRes = await cache.match(jsonFile.url);
    if (!modelRes || !jsonRes) throw new Error('Model ' + TUTUR_VOICES[voice].label + ' belum terunduh.');
    const cfg = await jsonRes.json();
    const buf = await modelRes.arrayBuffer();
    const session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
    return { session, cfg };
  })();
  tuturSessions.set(voice, promise);
  try { return await promise; }
  catch (err) { tuturSessions.delete(voice); throw err; }
}

async function synthesizeTutur(text, opts, onProgress) {
  const plain = text.replace(/<(?:laugh|breath|sigh)>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) throw new Error('Teks kosong.');
  const voice = TUTUR_VOICES[opts.voice] ? opts.voice : 'nina';
  setStatus('Menyiapkan Tutur ' + TUTUR_VOICES[voice].label + ' offline…');
  const [{ session, cfg }, g2p] = await Promise.all([loadTutur(voice), loadArboG2p()]);
  const lang = opts.lang === 'en' ? 'en' : 'id';
  const chunks = g2p.chunkTextForParadee(plain, 512, lang);
  if (!chunks.length) throw new Error('Teks tidak menghasilkan fonem yang bisa dibacakan Tutur.');
  const phonemeMap = cfg.phoneme_id_map || {};
  const inf = cfg.inference || {};
  const scales = new Float32Array([
    inf.noise_scale != null ? inf.noise_scale : 0.667,
    (inf.length_scale != null ? inf.length_scale : 1.0) / (opts.speed || 1),
    inf.noise_w != null ? inf.noise_w : 0.8,
  ]);
  const parts = [];
  let totalLen = 0;
  const silence = Math.round(0.12 * TUTUR_SAMPLE_RATE);
  for (let i = 0; i < chunks.length; i++) {
    const ipa = g2p.textToIpa(chunks[i], lang)
      .replace(/\u02a4/g, 'd\u0292').replace(/\u02a7/g, 't\u0283');
    const ids = [];
    for (const ch of ipa) {
      const mapped = phonemeMap[ch];
      if (mapped) ids.push(...mapped);
    }
    if (!ids.length) continue;
    const framed = [1, 0];
    for (const id of ids) framed.push(id, 0);
    framed.push(2);
    setStatus('Membuat suara Tutur ' + TUTUR_VOICES[voice].label + '… bagian ' + (i + 1) + '/' + chunks.length);
    const results = await session.run({
      input: new ort.Tensor('int64', BigInt64Array.from(framed.map(BigInt)), [1, framed.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(framed.length)]), [1]),
      scales: new ort.Tensor('float32', scales, [3]),
    });
    const out = results.output || results[Object.keys(results)[0]];
    const samples = Float32Array.from(out.data);
    if (parts.length) { parts.push(new Float32Array(silence)); totalLen += silence; }
    parts.push(samples); totalLen += samples.length;
    if (onProgress) onProgress((i + 1) / chunks.length);
  }
  if (!parts.length || !totalLen) throw new Error('Tutur mengembalikan audio kosong. Coba teks lain.');
  const joined = new Float32Array(totalLen);
  let offset = 0;
  for (const part of parts) { joined.set(part, offset); offset += part.length; }
  return { samples: joined, sampleRate: TUTUR_SAMPLE_RATE };
}

/* ================================================================
   MESIN 3 — SUPERTONIC 3 (pipeline lama dipertahankan)
   ================================================================ */
async function openModelCache() {
  if (!('caches' in window)) throw new Error('Cache Storage tidak tersedia di browser ini.');
  return caches.open(MODEL_CACHE);
}

async function cachedFileUrls() {
  const found = new Set();
  try {
    const cache = await openModelCache();
    const keys = await cache.keys();
    for (const req of keys) found.add(req.url);
  } catch (_) { /* anggap kosong */ }
  return found;
}

async function modelReadiness(voice) {
  const cached = await cachedFileUrls();
  const coreReady = CORE_FILES.filter((f) => cached.has(f.url)).length;
  const voiceReady = cached.has(voiceFile(voice).url);
  return {
    coreReady, coreTotal: CORE_FILES.length, voiceReady,
    ready: coreReady === CORE_FILES.length && voiceReady,
  };
}

function fileRow(f) {
  const div = document.createElement('div');
  div.className = 'file';
  div.id = 'file-' + f.id;
  div.innerHTML =
    '<div class="row"><span class="name"></span><span class="pct">menunggu</span></div>' +
    '<div class="bar"><i></i></div>';
  div.querySelector('.name').textContent = f.label + ' · ' + f.file;
  return div;
}

function setFileProgress(f, fraction, text, cls) {
  const row = $('file-' + f.id);
  if (!row) return;
  row.className = 'file' + (cls ? ' ' + cls : '');
  row.querySelector('.pct').textContent = text;
  row.querySelector('.bar i').style.width =
    Math.round(Math.min(1, Math.max(0, fraction)) * 100) + '%';
}

/* Unduh satu berkas ke Cache Storage dengan progress; lewati bila sudah ada. */
async function downloadFileToCache(cache, f, force) {
  if (!force) {
    const hit = await cache.match(f.url);
    if (hit) {
      setFileProgress(f, 1, 'sudah tersimpan', 'done');
      return hit;
    }
  }
  setFileProgress(f, 0, 'mengunduh…');
  const res = await fetch(f.url, { mode: 'cors' });
  if (!res.ok) throw new Error('Gagal mengunduh ' + f.file + ' (HTTP ' + res.status + ').');
  const total = Number(res.headers.get('content-length')) || 0;
  let blob;
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const parts = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      received += value.byteLength;
      if (total > 0) {
        setFileProgress(f, received / total,
          Math.round((received / total) * 100) + '% · ' + fmtBytes(received) + ' / ' + fmtBytes(total));
      } else {
        setFileProgress(f, 0, fmtBytes(received));
      }
    }
    blob = new Blob(parts, { type: res.headers.get('content-type') || 'application/octet-stream' });
  } else {
    blob = await res.blob();
  }
  const stored = new Response(blob, {
    headers: { 'Content-Type': blob.type || 'application/octet-stream' },
  });
  await cache.put(f.url, stored.clone());
  setFileProgress(f, 1, 'selesai · ' + fmtBytes(blob.size), 'done');
  return stored;
}

/* Unduh semua berkas inti + suara terpilih saja. */
async function downloadModel(voice, force) {
  if (state.downloading) throw new Error('Unduhan model sedang berjalan.');
  state.downloading = true;
  els.downloadModelBtn.disabled = true;
  const files = CORE_FILES.concat([voiceFile(voice)]);
  els.fileList.innerHTML = '';
  for (const f of files) els.fileList.appendChild(fileRow(f));
  try {
    const cache = await openModelCache();
    for (const f of files) {
      try {
        await downloadFileToCache(cache, f, !!force);
      } catch (err) {
        setFileProgress(f, 0, 'gagal', 'fail');
        throw err;
      }
    }
    sessionsPromise = null;
    indexerCache = null;
    styleCache.delete(voice);
    await refreshEngineStatus();
  } finally {
    state.downloading = false;
    els.downloadModelBtn.disabled = false;
  }
}

/* Ambil berkas dari cache; bila belum ada, unduh dulu (dengan progress). */
async function getModelFile(f) {
  const cache = await openModelCache();
  let res = await cache.match(f.url);
  if (!res) {
    if (!els.fileList.children.length) {
      for (const x of CORE_FILES.concat([voiceFile(state.voice)])) {
        els.fileList.appendChild(fileRow(x));
      }
    }
    if (!document.getElementById('file-' + f.id)) els.fileList.appendChild(fileRow(f));
    res = await downloadFileToCache(cache, f, false);
    refreshEngineStatus();
  }
  return res;
}

/* ---------- ONNX Runtime ---------- */
function configureOrt() {
  if (typeof ort === 'undefined') {
    throw new Error(
      'Mesin ONNX Runtime Web belum termuat dari CDN. Periksa koneksi untuk muatan pertama, lalu coba lagi.');
  }
  ort.env.wasm.wasmPaths =
    'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
  ort.env.wasm.numThreads =
    Math.min(4, navigator.hardwareConcurrency || 1);
  ort.env.logLevel = 'error';
}

async function loadSessions() {
  if (sessionsPromise) return sessionsPromise;
  sessionsPromise = (async () => {
    configureOrt();
    const opts = { executionProviders: ['wasm'] };
    const sessions = {};
    for (const id of ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder']) {
      const f = CORE_FILES.find((x) => x.id === id);
      const res = await getModelFile(f);
      const buf = await res.arrayBuffer();
      sessions[id] = await ort.InferenceSession.create(buf, opts);
    }
    await getModelFile(CORE_FILES.find((x) => x.id === 'tts_json'));
    return sessions;
  })();
  try {
    return await sessionsPromise;
  } catch (err) {
    sessionsPromise = null;
    throw err;
  }
}

async function loadIndexer() {
  if (indexerCache) return indexerCache;
  const res = await getModelFile(CORE_FILES.find((x) => x.id === 'unicode_indexer'));
  const json = await res.json();
  let table = json;
  if (json && !Array.isArray(json) && Array.isArray(json.unicode_indexer)) {
    table = json.unicode_indexer;
  }
  indexerCache = table;
  return table;
}

function indexerLookup(table, codePoint) {
  let v;
  if (Array.isArray(table)) v = table[codePoint];
  else if (table && typeof table === 'object') {
    v = table[codePoint];
    if (v == null) v = table[String.fromCodePoint(codePoint)];
  }
  return (typeof v === 'number' && v >= 0) ? v : 0;
}

function flattenNumbers(node, out) {
  out = out || [];
  if (Array.isArray(node)) {
    for (const x of node) flattenNumbers(x, out);
  } else if (typeof node === 'number') {
    out.push(node);
  }
  return out;
}

function extractStyle(json, key, expectedLen) {
  let node = json ? json[key] : null;
  if (node && !Array.isArray(node) && Array.isArray(node.data)) node = node.data;
  let flat = flattenNumbers(node);
  if (flat.length !== expectedLen && json && typeof json === 'object') {
    for (const k of Object.keys(json)) {
      let cand = json[k];
      if (cand && !Array.isArray(cand) && Array.isArray(cand.data)) cand = cand.data;
      const f = flattenNumbers(cand);
      if (f.length === expectedLen) { flat = f; break; }
    }
  }
  if (flat.length !== expectedLen) {
    throw new Error('Format gaya suara tidak dikenal (' + key + ': ' +
      flat.length + ' nilai, diharapkan ' + expectedLen + ').');
  }
  return Float32Array.from(flat);
}

async function loadStyle(voice) {
  if (styleCache.has(voice)) return styleCache.get(voice);
  const res = await getModelFile(voiceFile(voice));
  const json = await res.json();
  const style = {
    ttl: extractStyle(json, 'style_ttl', 50 * 256),
    dp: extractStyle(json, 'style_dp', 8 * 16),
  };
  styleCache.set(voice, style);
  return style;
}

/* ---------- Preprocess teks Supertonic ---------- */
function preprocess(text, lang) {
  let t = String(text).normalize('NFKD');
  t = t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '');
  t = t.replace(/\s+/g, ' ').trim();
  const trailingTag = t.match(/(?:\s*<(?:laugh|breath|sigh)>)+\s*$/);
  const core = trailingTag ? t.slice(0, t.length - trailingTag[0].length) : t;
  if (core && !/[.!?…]["')\]]*$/.test(core)) {
    t = core + '.' + (trailingTag ? ' ' + trailingTag[0].trim() : '');
  }
  return '<' + lang + '>' + t + '</' + lang + '>';
}

function splitChunks(text, lang) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_CHUNK_CHARS) return clean ? [clean] : [];
  let sentences;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter(lang || 'id', { granularity: 'sentence' });
    sentences = Array.from(seg.segment(clean), (s) => s.segment.trim()).filter(Boolean);
  } else {
    sentences = (clean.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) || [clean])
      .map((s) => s.trim()).filter(Boolean);
  }
  const chunks = [];
  let cur = '';
  const pushLong = (s) => {
    let part = '';
    for (const word of s.split(' ')) {
      if (part && (part.length + 1 + word.length) > MAX_CHUNK_CHARS) {
        chunks.push(part);
        part = word;
      } else {
        part = part ? part + ' ' + word : word;
      }
      while (part.length > MAX_CHUNK_CHARS) {
        chunks.push(part.slice(0, MAX_CHUNK_CHARS));
        part = part.slice(MAX_CHUNK_CHARS);
      }
    }
    if (part) chunks.push(part);
  };
  for (const s of sentences) {
    if (s.length > MAX_CHUNK_CHARS) {
      if (cur) { chunks.push(cur); cur = ''; }
      pushLong(s);
    } else if (!cur) {
      cur = s;
    } else if (cur.length + 1 + s.length <= MAX_CHUNK_CHARS) {
      cur += ' ' + s;
    } else {
      chunks.push(cur);
      cur = s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function gaussianNoise(n) {
  const out = new Float32Array(n);
  let spare = null;
  for (let i = 0; i < n; i++) {
    if (spare !== null) { out[i] = spare; spare = null; continue; }
    let u = 0, v = 0, s = 0;
    do {
      u = Math.random() * 2 - 1;
      v = Math.random() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const mul = Math.sqrt(-2 * Math.log(s) / s);
    out[i] = u * mul;
    spare = v * mul;
  }
  return out;
}

function firstOutput(results) {
  const keys = Object.keys(results);
  if (!keys.length) throw new Error('Model tidak mengembalikan keluaran.');
  return results[keys[0]];
}

/* ---------- Sintesis Supertonic satu potong ---------- */
async function synthesizeChunk(sessions, style, indexer, chunkText, opts, onStep) {
  const wrapped = preprocess(chunkText, opts.lang);
  const codePoints = Array.from(wrapped, (ch) => ch.codePointAt(0));
  const L = codePoints.length;
  const ids = new BigInt64Array(L);
  for (let i = 0; i < L; i++) ids[i] = BigInt(indexerLookup(indexer, codePoints[i]));

  const textIds = new ort.Tensor('int64', ids, [1, L]);
  const textMask = new ort.Tensor('float32', new Float32Array(L).fill(1), [1, 1, L]);
  const styleTtl = new ort.Tensor('float32', style.ttl, [1, 50, 256]);
  const styleDp = new ort.Tensor('float32', style.dp, [1, 8, 16]);

  const durOut = await sessions.duration_predictor.run({
    text_ids: textIds, style_dp: styleDp, text_mask: textMask,
  });
  let duration = Number(firstOutput(durOut).data[0]);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Prediktor durasi mengembalikan durasi tidak valid.');
  }
  duration /= opts.speed;

  const encOut = await sessions.text_encoder.run({
    text_ids: textIds, style_ttl: styleTtl, text_mask: textMask,
  });
  const textEmb = firstOutput(encOut);

  const latentLen = Math.max(1, Math.ceil(duration * SAMPLE_RATE / CHUNK_SIZE));
  let noisy = new ort.Tensor(
    'float32', gaussianNoise(LATENT_DIM * latentLen), [1, LATENT_DIM, latentLen]);
  const latentMask = new ort.Tensor(
    'float32', new Float32Array(latentLen).fill(1), [1, 1, latentLen]);

  for (let step = 0; step < opts.totalStep; step++) {
    if (onStep) onStep(step, opts.totalStep);
    const out = await sessions.vector_estimator.run({
      noisy_latent: noisy,
      text_emb: textEmb,
      style_ttl: styleTtl,
      latent_mask: latentMask,
      text_mask: textMask,
      current_step: new ort.Tensor('float32', Float32Array.from([step]), [1]),
      total_step: new ort.Tensor('float32', Float32Array.from([opts.totalStep]), [1]),
    });
    noisy = firstOutput(out);
  }

  const vocOut = await sessions.vocoder.run({ latent: noisy });
  const wav = firstOutput(vocOut).data;
  const keep = Math.min(wav.length, Math.floor(duration * SAMPLE_RATE));
  return Float32Array.from(wav.subarray ? wav.subarray(0, keep) : wav.slice(0, keep));
}

async function synthesizeSupertonic(text, opts, onProgress) {
  setStatus('Menyiapkan Supertonic 3 Plus offline…');
  const [sessions, style, indexer] = await Promise.all([
    loadSessions(), loadStyle(opts.voice), loadIndexer(),
  ]);
  const chunks = splitChunks(text, opts.lang);
  if (!chunks.length) throw new Error('Teks kosong.');
  const silence = Math.round(SILENCE_SECONDS * SAMPLE_RATE);
  const parts = [];
  let totalLen = 0;
  for (let i = 0; i < chunks.length; i++) {
    const samples = await synthesizeChunk(sessions, style, indexer, chunks[i], opts,
      (step, total) => {
        setStatus('Membuat suara Supertonic… bagian ' + (i + 1) + '/' + chunks.length +
          ', langkah ' + (step + 1) + '/' + total);
        if (onProgress) onProgress((i + (step + 1) / total) / chunks.length);
      });
    if (i > 0) { parts.push(new Float32Array(silence)); totalLen += silence; }
    parts.push(samples);
    totalLen += samples.length;
  }
  const joined = new Float32Array(totalLen);
  let offset = 0;
  for (const p of parts) { joined.set(p, offset); offset += p.length; }
  return { samples: joined, sampleRate: SAMPLE_RATE };
}

/* Dekode blob audio (hasil cadangan online) jadi AudioBuffer. */
async function decodeAudioBlob(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error('WebAudio tidak tersedia di browser ini.');
  const ctx = new Ctx();
  try {
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    if (ctx.close) ctx.close().catch(() => {});
  }
}

/* ================================================================
   CADANGAN ONLINE edge-tts — hanya bila model mesin terpilih belum
   terunduh. Selalu dilabeli EDGE_FALLBACK_LABEL.
   ================================================================ */
async function synthesizeEdgeFallback(text, opts) {
  const plain = text.replace(/<(?:laugh|breath|sigh)>/g, ' ').replace(/\s+/g, ' ').trim();
  setStatus(EDGE_FALLBACK_LABEL + ' — mencoba /api/edge-tts…');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  let res;
  try {
    res = await fetch('/api/edge-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: plain,
        voice: opts.voice,
        lang: opts.lang,
        language: opts.lang,
        speed: opts.speed,
        rate: Math.round((opts.speed - 1) * 100),
      }),
      signal: ctrl.signal,
    });
  } catch (err) {
    throw new Error(
      EDGE_FALLBACK_LABEL + ', tetapi endpoint lokal /api/edge-tts tidak merespons' +
      (err && err.name === 'AbortError' ? ' (timeout)' : '') +
      '. Browser tidak bisa terhubung langsung ke WebSocket Bing karena header, ' +
      'jadi jalankan server MCP lokal, atau unduh model mesin terpilih di bawah.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = 'HTTP ' + res.status;
    try {
      const j = await res.json();
      if (j && (j.error || j.message)) detail += ' — ' + (j.error || j.message);
    } catch (_) { /* bukan JSON */ }
    throw new Error(EDGE_FALLBACK_LABEL + ' gagal (' + detail +
      '). Unduh model mesin terpilih di bawah agar bisa offline.');
  }
  const blob = await res.blob();
  if (!blob.size) throw new Error(EDGE_FALLBACK_LABEL + ' mengembalikan audio kosong.');
  return blob;
}

/* ================================================================
   WAV (dengan metadata LIST INFO "Audio hasil AI") / MP3
   ================================================================ */
function encodeWav(samples, sampleRate) {
  const n = samples.length;
  const info = [
    ['INAM', AI_LABEL + ' — Aster TTS'],
    ['ICMT', AI_LABEL + '. Dihasilkan oleh Aster TTS; bukan rekaman manusia.'],
    ['IART', 'Aster TTS'],
  ];
  const infoChunks = info.map(([id, value]) => {
    const bytes = new TextEncoder().encode(value + '\0');
    return { id, bytes, padded: bytes.length + (bytes.length % 2) };
  });
  const listSize = 4 + infoChunks.reduce((sum, c) => sum + 8 + c.padded, 0);
  const dataSize = n * 2;
  const buffer = new ArrayBuffer(12 + 24 + 8 + listSize + 8 + dataSize);
  const view = new DataView(buffer);
  const bytesAll = new Uint8Array(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);            // PCM
  view.setUint16(22, 1, true);            // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);           // 16-bit
  let off = 36;
  writeStr(off, 'LIST');
  view.setUint32(off + 4, listSize, true);
  writeStr(off + 8, 'INFO');
  off += 12;
  for (const c of infoChunks) {
    writeStr(off, c.id);
    view.setUint32(off + 4, c.bytes.length, true);
    bytesAll.set(c.bytes, off + 8);
    off += 8 + c.padded;
  }
  writeStr(off, 'data');
  view.setUint32(off + 4, dataSize, true);
  off += 8;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const gain = peak > 1 ? 1 / peak : 1;
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] * gain));
    view.setInt16(off + i * 2, Math.round(s * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function checkMp3Support() {
  if (state.mp3Supported !== null) return state.mp3Supported;
  state.mp3Supported = false;
  try {
    if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined' &&
        typeof AudioEncoder.isConfigSupported === 'function') {
      const r = await AudioEncoder.isConfigSupported({
        codec: 'mp3', sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate: 128000,
      });
      state.mp3Supported = !!(r && r.supported);
    }
  } catch (_) { state.mp3Supported = false; }
  els.mp3Hint.textContent = state.mp3Supported
    ? 'MP3 dibuat di perangkat lewat WebCodecs.'
    : 'MP3 tidak tersedia di browser ini (WebCodecs AudioEncoder codec mp3 tidak didukung) — gunakan WAV.';
  updateDownloadButtons();
  return state.mp3Supported;
}

async function encodeMp3(samples, sampleRate) {
  if (!(await checkMp3Support())) {
    throw new Error('MP3 tidak didukung browser ini (WebCodecs tidak tersedia). Silakan unduh WAV.');
  }
  const parts = [];
  let encodeError = null;
  const encoder = new AudioEncoder({
    output: (chunk) => {
      const buf = new Uint8Array(chunk.byteLength);
      chunk.copyTo(buf);
      parts.push(buf);
    },
    error: (e) => { encodeError = e; },
  });
  encoder.configure({
    codec: 'mp3', sampleRate, numberOfChannels: 1, bitrate: 128000,
  });
  const frameSize = 1024;
  for (let off = 0; off < samples.length; off += frameSize) {
    const slice = samples.subarray(off, Math.min(samples.length, off + frameSize));
    const data = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: slice.length,
      numberOfChannels: 1,
      timestamp: Math.round((off / sampleRate) * 1e6),
      data: slice,
    });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  if (encodeError) throw encodeError;
  if (!parts.length) throw new Error('Encoder MP3 tidak menghasilkan data.');
  return new Blob(parts, { type: 'audio/mpeg' });
}

/* Dekode blob audio jadi sampel mono untuk ekspor WAV/MP3. */
async function decodeToSamples(blob) {
  try {
    const buf = await decodeAudioBlob(blob);
    const ch0 = buf.getChannelData(0);
    let mono;
    if (buf.numberOfChannels > 1) {
      mono = new Float32Array(buf.length);
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < buf.length; i++) mono[i] += d[i] / buf.numberOfChannels;
      }
    } else {
      mono = Float32Array.from(ch0);
    }
    return { samples: mono, sampleRate: buf.sampleRate };
  } catch (_) {
    return null;
  }
}

function fileName(ext, text) {
  const slug = (text || '')
    .replace(/<(?:laugh|breath|sigh)>/g, ' ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40).replace(/-+$/, '');
  return 'aster-tts-AI' + (slug ? '-' + slug : '') + '.' + ext;
}

function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function updateDownloadButtons() {
  const has = !!state.audio;
  els.dlWav.disabled = !has;
  const alreadyMp3 = has && /mpeg|mp3/i.test(state.audio.blob.type || '');
  els.dlMp3.disabled = !(has && (state.mp3Supported || alreadyMp3));
}

/* ---------- Status tiap mesin ---------- */
async function refreshEngineStatus() {
  const [arboCached, sup, tutur] = await Promise.all([
    arboModelCached(),
    modelReadiness(state.voice),
    tuturReadiness(state.tuturVoice),
  ]);

  setEstate('arbo', arboCached ? 'siap offline' : 'belum diunduh · 2,69 MB',
    arboCached ? 'ready' : 'off');
  els.arboModelDesc.textContent = arboCached
    ? 'Model .pdn tersimpan di IndexedDB perangkat. Arbo jalan offline, bilingual id/en 24 kHz.'
    : 'Model .pdn 2,69 MB br11 (cold 2,79 MB; terukur 4,79 MB tanpa kompresi brotli dari Hugging Face) diunduh sekali ke IndexedDB perangkat, lalu offline. Runtime WASM + G2P sudah terbundel di aplikasi.';
  els.downloadArboLabel.textContent = arboCached
    ? 'Periksa / muat Arbo'
    : 'Unduh Arbo (2,69 MB)';

  const tuturInfo = TUTUR_VOICES[state.tuturVoice];
  setEstate('tutur', tutur.ready ? 'siap offline · ' + tuturInfo.label
    : 'belum diunduh · 60,57 MB', tutur.ready ? 'ready' : 'off');
  els.tuturModelDesc.textContent = tutur.ready
    ? tuturInfo.label + ' tersimpan di perangkat. Tutur jalan offline, bilingual id/en 22,05 kHz.'
    : 'Model FP32 60,57 MB per suara diunduh sekali ke Cache Storage perangkat, lalu offline. Hanya suara terpilih (' +
      tuturInfo.label + ') yang ikut diunduh.';
  els.downloadTuturLabel.textContent = tutur.ready
    ? 'Periksa / unduh ulang ' + tuturInfo.label
    : 'Unduh ' + tuturInfo.label + ' (60,57 MB)';

  if (sup.ready) {
    setEstate('supertonic', 'siap offline', 'ready');
    els.modelDesc.textContent =
      'Semua berkas model + suara ' + state.voice +
      ' tersimpan di perangkat. Sintesis berjalan tanpa internet.';
    els.downloadModelLabel.textContent = 'Periksa / unduh ulang';
  } else if (sup.coreReady > 0 || sup.voiceReady) {
    setEstate('supertonic',
      'sebagian · ' + sup.coreReady + '/' + sup.coreTotal + ' berkas', '');
    els.modelDesc.textContent = sup.coreReady === sup.coreTotal
      ? 'Berkas inti lengkap; suara ' + state.voice + ' belum tersimpan. Tekan tombol di bawah untuk melengkapi (unduhan kecil).'
      : 'Model terunduh sebagian (' + sup.coreReady + '/' + sup.coreTotal +
        ' berkas inti). Berkas yang sudah ada tidak diunduh ulang.';
    els.downloadModelLabel.textContent = 'Lengkapi unduhan Supertonic 3 Plus';
  } else {
    setEstate('supertonic', 'belum diunduh · 139 MiB', 'off');
    els.modelDesc.textContent =
      'Model ONNX INT8 139 MiB diunduh sekali ke Cache Storage perangkat, lalu offline. Hanya suara terpilih (' +
      state.voice + ') yang ikut diunduh.';
    els.downloadModelLabel.textContent = 'Unduh Supertonic 3 Plus (139 MiB)';
  }

  if (state.engine === 'arbo') {
    setPill(arboCached ? 'Arbo siap offline' : 'Arbo belum diunduh',
      arboCached ? 'ready' : 'off');
  } else if (state.engine === 'tutur') {
    setPill(tutur.ready ? 'Tutur ' + tuturInfo.label + ' siap offline' : 'Tutur belum diunduh',
      tutur.ready ? 'ready' : 'off');
  } else {
    setPill(sup.ready ? 'Supertonic siap offline'
      : (sup.coreReady > 0 ? 'Supertonic sebagian' : 'Supertonic belum ada'),
      sup.ready ? 'ready' : (sup.coreReady > 0 ? '' : 'off'));
  }
  return { arboCached, sup, tutur };
}

/* ---------- Riwayat lokal ---------- */
function loadHistory() {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(h) ? h.filter((x) => x && ENGINES[x.engine]) : [];
  } catch (_) { return []; }
}

function saveHistoryItem(item) {
  let h = loadHistory().filter((x) =>
    !(x.text === item.text && x.engine === item.engine && x.voice === item.voice &&
      x.lang === item.lang && x.speed === item.speed));
  h.unshift(item);
  h = h.slice(0, 30);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); } catch (_) { /* abaikan */ }
  renderHistory();
}

function renderHistory() {
  const h = loadHistory();
  els.historyList.innerHTML = '';
  for (const item of h) {
    const engine = item.engine;
    const div = document.createElement('div');
    div.className = 'hist';
    const p = document.createElement('p');
    p.textContent = item.text;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const when = item.at ? new Date(item.at).toLocaleString('id-ID', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }) : '';
    meta.textContent = [
      ENGINES[engine].name,
      item.voiceLabel || item.voice,
      item.lang,
      item.speed ? fmtSpeed(item.speed) : '',
      AI_LABEL,
      when,
    ].filter(Boolean).join(' · ');
    const acts = document.createElement('div');
    acts.className = 'acts';
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = 'btn';
    replay.textContent = 'Putar ulang';
    replay.addEventListener('click', () => {
      els.text.value = item.text;
      if (typeof item.speed === 'number') state.speed = item.speed;
      if (engine === 'arbo' && ['id', 'en'].includes(item.lang)) state.arboLang = item.lang;
      if (engine === 'tutur') {
        if (TUTUR_VOICES[item.voice]) state.tuturVoice = item.voice;
        if (['id', 'en'].includes(item.lang)) state.tuturLang = item.lang;
      }
      if (engine === 'supertonic') {
        if (VOICES.includes(item.voice)) state.voice = item.voice;
        if (LANGUAGES.some(([c]) => c === item.lang)) state.lang = item.lang;
        if ([5, 8, 12].includes(item.totalStep)) state.totalStep = item.totalStep;
      }
      syncControls();
      selectEngine(engine);
      saveSettings();
      play();
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn ghost';
    del.textContent = 'Hapus';
    del.addEventListener('click', () => {
      const rest = loadHistory().filter((x) =>
        !(x.at === item.at && x.text === item.text));
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(rest)); } catch (_) { /* abaikan */ }
      renderHistory();
    });
    acts.append(replay, del);
    div.append(p, meta, acts);
    els.historyList.appendChild(div);
  }
}

/* ---------- Tampilkan hasil ---------- */
async function presentAudio({ samples, sampleRate, blob, text, engineLabel }) {
  let finalSamples = samples || null;
  let finalRate = sampleRate || SAMPLE_RATE;
  let finalBlob = blob || null;
  if (!finalBlob && finalSamples) finalBlob = encodeWav(finalSamples, finalRate);
  if (finalBlob && !finalSamples) {
    const decoded = await decodeToSamples(finalBlob);
    if (decoded) { finalSamples = decoded.samples; finalRate = decoded.sampleRate; }
  }
  if (state.audio && state.audio.url) URL.revokeObjectURL(state.audio.url);
  const url = URL.createObjectURL(finalBlob);
  state.audio = {
    samples: finalSamples, sampleRate: finalRate,
    blob: finalBlob, url, text, engineLabel,
  };
  els.player.src = url;
  els.player.classList.add('show');
  els.aiLabelText.textContent = AI_LABEL + ' · ' + engineLabel;
  els.aiLabel.classList.add('show');
  updateDownloadButtons();
  const seconds = finalSamples ? finalSamples.length / finalRate : 0;
  try { await els.player.play(); } catch (_) { /* autoplay diblokir */ }
  return seconds;
}

function setBusy(busy, label) {
  state.busy = busy;
  els.playBtn.disabled = busy;
  els.playBtn.classList.toggle('busy', busy);
  els.playLabel.textContent = label || (busy ? 'Memproses…' : 'Putar');
  if (!busy) setSynthProgress(null);
}

/* ---------- Putar sesuai mesin terpilih ---------- */
async function play(opts) {
  if (state.busy) return;
  const text = ((opts && opts.textOverride) || els.text.value).trim();
  if (!text) {
    setStatus('Tulis teks dulu, lalu tekan Putar.', 'err');
    els.text.focus();
    return;
  }
  const engine = state.engine;
  setBusy(true);
  setSynthProgress(0.02);
  try {
    let result = null; // {samples,sampleRate} | {blob}
    let engineLabel = ENGINES[engine].name;
    let voiceLabel = '';
    let lang = 'id';
    let usedFallback = false;

    const runFallback = async (reason) => {
      usedFallback = true;
      engineLabel = EDGE_FALLBACK_LABEL;
      const blob = await synthesizeEdgeFallback(text, {
        voice: state.voice, lang, speed: state.speed,
      });
      return { blob };
    };

    if (engine === 'arbo') {
      lang = state.arboLang;
      voiceLabel = 'Sam';
      if (await arboModelCached()) {
        result = await synthesizeArbo(text, { lang, speed: state.speed }, setSynthProgress);
      } else {
        try {
          result = await runFallback();
        } catch (err) {
          throw new Error(err.message +
            ' Atau tekan “Unduh Arbo (2,69 MB)” di bawah — sekali unduh, sesudah itu offline.');
        }
      }
    } else if (engine === 'tutur') {
      lang = state.tuturLang;
      voiceLabel = TUTUR_VOICES[state.tuturVoice].label;
      const readiness = await tuturReadiness(state.tuturVoice);
      if (readiness.ready) {
        result = await synthesizeTutur(text, {
          voice: state.tuturVoice, lang, speed: state.speed,
        }, setSynthProgress);
      } else {
        try {
          result = await runFallback();
        } catch (err) {
          throw new Error(err.message +
            ' Atau tekan “Unduh ' + voiceLabel + ' (60,57 MB)” di bawah — sekali unduh, sesudah itu offline.');
        }
      }
    } else {
      lang = state.lang;
      voiceLabel = state.voice;
      const readiness = await modelReadiness(state.voice);
      if (readiness.ready) {
        result = await synthesizeSupertonic(text, {
          voice: state.voice, lang, speed: state.speed, totalStep: state.totalStep,
        }, setSynthProgress);
      } else {
        try {
          result = await runFallback();
        } catch (err) {
          throw new Error(err.message +
            ' Model Supertonic 3 Plus belum lengkap — tekan “Unduh Supertonic 3 Plus (139 MiB)” di bawah, sesudah itu Putar berjalan tanpa internet.');
        }
      }
    }

    const seconds = await presentAudio({ ...result, text, engineLabel });
    setStatus('Selesai (' + engineLabel + ')' +
      (seconds ? ' · ' + seconds.toFixed(1).replace('.', ',') + ' detik' : '') +
      ' · ' + voiceLabel + ' · ' + lang + ' · ' + AI_LABEL,
      usedFallback ? '' : 'ok');
    if (!(opts && opts.skipHistory)) {
      saveHistoryItem({
        text, engine,
        voice: engine === 'tutur' ? state.tuturVoice : state.voice,
        voiceLabel, lang,
        speed: state.speed, totalStep: state.totalStep, at: Date.now(),
      });
    }
    saveSettings();
    refreshEngineStatus();
  } catch (err) {
    console.error(err);
    setStatus(err && err.message ? err.message : 'Gagal membuat suara. Coba lagi.', 'err');
  } finally {
    setBusy(false);
  }
}

/* ---------- Kejadian UI ---------- */
function bindEvents() {
  els.engineGrid.querySelectorAll('.engine').forEach((btn) => {
    btn.addEventListener('click', () => selectEngine(btn.dataset.engine));
  });

  els.text.addEventListener('input', () => { updateCharCount(); saveSettings(); });

  document.querySelectorAll('[data-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag;
      const start = els.text.selectionStart ?? els.text.value.length;
      const end = els.text.selectionEnd ?? els.text.value.length;
      const before = els.text.value.slice(0, start);
      const after = els.text.value.slice(end);
      const lead = before && !/\s$/.test(before) ? ' ' : '';
      const trail = after && !/^\s/.test(after) ? ' ' : '';
      els.text.value = before + lead + tag + trail + after;
      const pos = (before + lead + tag).length;
      els.text.focus();
      els.text.setSelectionRange(pos, pos);
      updateCharCount();
      saveSettings();
    });
  });

  els.arboLang.addEventListener('change', () => {
    state.arboLang = els.arboLang.value;
    saveSettings();
  });
  els.lang.addEventListener('change', () => {
    state.lang = els.lang.value;
    saveSettings();
    updateCharCount();
  });
  document.querySelectorAll('[data-speed]').forEach((input) => {
    input.addEventListener('input', () => {
      state.speed = Number(input.value);
      syncSpeedControls();
      saveSettings();
    });
  });

  els.playBtn.addEventListener('click', () => play());


  els.dlWav.addEventListener('click', () => {
    if (!state.audio) return;
    const blob = state.audio.samples
      ? encodeWav(state.audio.samples, state.audio.sampleRate)
      : state.audio.blob;
    triggerDownload(blob, fileName('wav', state.audio.text));
    setStatus('WAV diunduh · ' + AI_LABEL + '.', 'ok');
  });

  els.dlMp3.addEventListener('click', async () => {
    if (!state.audio) return;
    try {
      if (/mpeg|mp3/i.test(state.audio.blob.type || '') && !state.audio.samples) {
        triggerDownload(state.audio.blob, fileName('mp3', state.audio.text));
      } else if (state.audio.samples) {
        setStatus('Membuat MP3 lewat WebCodecs…');
        const blob = await encodeMp3(state.audio.samples, state.audio.sampleRate);
        triggerDownload(blob, fileName('mp3', state.audio.text));
      } else {
        throw new Error('Audio ini tidak bisa dikonversi ke MP3 di browser ini. Silakan unduh WAV.');
      }
      setStatus('MP3 diunduh · ' + AI_LABEL + '.', 'ok');
    } catch (err) {
      setStatus(err.message || 'Gagal membuat MP3. Silakan unduh WAV.', 'err');
    }
  });

  els.downloadArboBtn.addEventListener('click', downloadArboModel);
  els.deleteArboBtn.addEventListener('click', async () => {
    try {
      if (arboRuntimePromise) {
        const runtime = await arboRuntimePromise.catch(() => null);
        if (runtime && runtime.dispose) runtime.dispose();
        arboRuntimePromise = null;
      }
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(ARBO_CACHE_DB);
        req.onsuccess = resolve;
        req.onerror = resolve;
        req.onblocked = resolve;
      });
      els.arboFileList.innerHTML = '';
      await refreshEngineStatus();
      setStatus('Model Arbo dihapus dari perangkat. Unduh lagi (2,69 MB) bila ingin offline.', 'ok');
    } catch (err) {
      setStatus('Gagal menghapus model Arbo: ' + (err.message || err), 'err');
    }
  });

  els.tuturLang.addEventListener('change', () => {
    state.tuturLang = els.tuturLang.value;
    saveSettings();
  });
  els.downloadTuturBtn.addEventListener('click', downloadTuturModel);
  els.deleteTuturBtn.addEventListener('click', async () => {
    try {
      const cache = await openModelCache();
      for (const voice of Object.keys(TUTUR_VOICES)) {
        for (const f of tuturFiles(voice)) await cache.delete(f.url);
        tuturSessions.delete(voice);
      }
      els.tuturFileList.innerHTML = '';
      await refreshEngineStatus();
      setStatus('Model Tutur Nina/Omar dihapus dari perangkat. Unduh lagi (60,57 MB/suara) bila ingin offline.', 'ok');
    } catch (err) {
      setStatus('Gagal menghapus model Tutur: ' + (err.message || err), 'err');
    }
  });

  els.downloadModelBtn.addEventListener('click', async () => {
    if (state.downloading) return;
    const r = await modelReadiness(state.voice);
    setStatus(r.ready
      ? 'Memeriksa berkas Supertonic…'
      : 'Mengunduh Supertonic 3 Plus 139 MiB sekali — sesudah ini bisa offline. Jangan tutup halaman.');
    try {
      await downloadModel(state.voice, false);
      setStatus('Supertonic 3 Plus siap. Sekarang bisa dipakai offline.', 'ok');
    } catch (err) {
      console.error(err);
      setStatus('Unduhan Supertonic 3 Plus gagal: ' + (err.message || err) +
        ' Periksa koneksi lalu coba lagi; berkas yang sudah tersimpan tidak diunduh ulang.', 'err');
      refreshEngineStatus();
    }
  });

  els.deleteModelBtn.addEventListener('click', async () => {
    try {
      if ('caches' in window) {
        const cache = await openModelCache();
        for (const f of CORE_FILES) await cache.delete(f.url);
        for (const v of VOICES) await cache.delete(voiceFile(v).url);
      }
      sessionsPromise = null;
      indexerCache = null;
      styleCache.clear();
      els.fileList.innerHTML = '';
      await refreshEngineStatus();
      setStatus('Model Supertonic 3 Plus dihapus dari perangkat. Unduh lagi bila ingin offline.', 'ok');
    } catch (err) {
      setStatus('Gagal menghapus model: ' + (err.message || err), 'err');
    }
  });

  els.clearHistoryBtn.addEventListener('click', () => {
    try { localStorage.removeItem(HISTORY_KEY); } catch (_) { /* abaikan */ }
    renderHistory();
  });

  window.addEventListener('online', () => refreshEngineStatus());
  window.addEventListener('offline', () => refreshEngineStatus());

  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    els.installBtn.classList.add('show');
  });
  els.installBtn.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (_) { /* abaikan */ }
    installPrompt = null;
    els.installBtn.classList.remove('show');
  });
}

/* ---------- Gemma 3 270M IT (AI teks opsional, Gemma Terms) ----------
   Bobot TIDAK dibundel. Unduh gated dari google/gemma-3-270m-it setelah
   pengguna menerima Gemma Terms sendiri, atau via Ollama lokal
   (gemma3:270m-it-qat). Status dideteksi asli dari Ollama 127.0.0.1:11434. */
const GEMMA_MODEL = 'gemma3:270m-it-qat';
const OLLAMA = 'http://127.0.0.1:11434';
async function gemmaRefresh() {
  if (!els.gemmaStatus) return;
  try {
    const r = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const found = (data.models || []).find((m) => (m.name || m.model || '').startsWith('gemma3:270m'));
    if (found) {
      const gb = found.size ? ' · ' + (found.size / 1e9).toFixed(2) + ' GB' : '';
      els.gemmaStatus.textContent = 'Status: terpasang di Ollama lokal (' + (found.name || found.model) + gb + ')';
      els.gemmaStatus.style.color = 'var(--ok)';
      els.downloadGemmaLabel.textContent = 'Sudah terpasang';
    } else {
      els.gemmaStatus.textContent = 'Status: Ollama lokal jalan, model belum terpasang';
      els.gemmaStatus.style.color = 'var(--warn)';
      els.downloadGemmaLabel.textContent = 'Unduh via Ollama lokal';
    }
  } catch (_) {
    els.gemmaStatus.textContent = 'Status: Ollama lokal tidak terdeteksi (pasang Ollama, atau unduh gated dari halaman resmi)';
    els.gemmaStatus.style.color = 'var(--warn)';
  }
}
function bindGemma() {
  if (!els.downloadGemmaBtn) return;
  els.downloadGemmaBtn.addEventListener('click', async () => {
    els.downloadGemmaBtn.disabled = true;
    els.gemmaStatus.textContent = 'Mengunduh ' + GEMMA_MODEL + ' via Ollama lokal… jangan tutup halaman.';
    try {
      const r = await fetch(OLLAMA + '/api/pull', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: GEMMA_MODEL, stream: false }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      setStatus('Gemma 3 270M IT terpasang lokal via Ollama. Lisensi Gemma Terms of Use berlaku.', 'ok');
    } catch (err) {
      setStatus('Unduh Gemma gagal: Ollama lokal tidak terjangkau. Pasang Ollama lalu jalankan ollama run ' + GEMMA_MODEL + ', atau terima Gemma Terms di halaman resmi Google/HF.', 'err');
    } finally {
      els.downloadGemmaBtn.disabled = false;
      gemmaRefresh();
    }
  });
  els.deleteGemmaBtn.addEventListener('click', async () => {
    try {
      const r = await fetch(OLLAMA + '/api/delete', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: GEMMA_MODEL }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      setStatus('Model Gemma dihapus dari Ollama lokal.', 'ok');
    } catch (_) {
      setStatus('Hapus Gemma gagal: Ollama lokal tidak terjangkau atau model belum terpasang. Hapus manual: ollama rm ' + GEMMA_MODEL, 'err');
    }
    gemmaRefresh();
  });
  gemmaRefresh();
}

/* ---------- Mulai ---------- */
loadSettings();
syncControls();
bindEvents();
bindGemma();
renderHistory();
selectEngine(state.engine);
refreshEngineStatus();
checkMp3Support();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker gagal didaftarkan:', err);
    });
  });
}
