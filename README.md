# Aster TTS — 3 Mesin Suara

App TTS khusus: suara AI jalan di perangkat sendiri, AI agent terhubung lewat MCP dan bisa mengatur mesin/suara/bahasa/kecepatan.

## Tiga mesin

| Mesin | Peran | Ukuran unduh | Bahasa | Suara | Lisensi |
|---|---|---|---|---|---|
| **Arbo Nano Sam v3 Plus** | Ultra ringan, utama, bawaan HP | 2,79 MB cold (`.pdn` 2,69 MB br11) | Indonesia + Inggris, 24 kHz | 1 suara Sam | Apache-2.0 bobot, MIT kode |
| **Tutur Nina/Omar v3** | Suara wanita/pria id/en kualitas VITS | FP32 60,57 MB/suara (PWA, hanya suara terpilih); INT8 19,3 MB/suara (MCP lokal) | Indonesia + Inggris, 22,05 kHz | Nina v3.0 wanita, Omar v3.1 pria | Apache-2.0 |
| **Supertonic 3 Plus** | Plus, lebih kaya | 139 MiB INT8 | 31 termasuk Indonesia | Preset F1–F5, M1–M5 + tag emosi `<laugh>` `<breath>` `<sigh>` | OpenRAIL-M © Supertone Inc |

Angka jujur:
- Arbo Plus: 4,64M param, UTMOS 3,202, WASM 58,8×RT, TTFA 35,8 ms (klaim upstream arbo-team, v3.3.0). Terukur di VM ini (ONNX CPU): 5,47 detik audio dibuat 0,34 detik.
- Supertonic 3: 99M param ONNX, 44,1 kHz. INT8 di sini 139 MiB (FP32 asli ±400 MB). Terukur di VM: kalimat Indonesia 5,06 detik dibuat 1,72 detik; pipeline browser (ORT Web) terverifikasi setara di Python, 4,88 detik.
- Tutur: 23,66M param/suara, UTMOS Nina 3,652 / Omar 3,241 (klaim upstream). Terukur di VM (INT8): Nina audio 6,65 detik dibuat 2,76 detik, Omar 6,63 detik dibuat 2,42 detik. Koreksi ukuran: 60,57 MB itu **per suara**, bukan gabungan.
- Ketiga mesin memakai suara preset bawaan.
- Fallback **edge-tts** online tanpa key hanya bila model mesin terpilih belum terunduh, selalu berlabel jelas. Di VM ini edge-tts gagal SSL lewat proxy; di HP internet langsung seharusnya jalan.

## Isi

- `app/` — PWA Android mobile-first: pemilih 3 mesin, teks, bahasa, kecepatan, suara preset + tag emosi, putar, unduh WAV/MP3 berlabel Audio AI, riwayat, status unduhan model per mesin, offline sesudah model terunduh.
- `mcp/` — MCP server stdio untuk Capy/OpenCode/Kilo: `tts_speak`, `tts_list_voices`, `tts_set_voice`, `tts_set_engine`, `tts_export`, `tts_status`.
- `model-arbo/`, `model-tutur/`, `model/` — model, tidak ikut repo; unduh via `unduh-model.sh`.
- `vendor/arbo/` — G2P Python MIT dari ARBO-TEAM untuk MCP.
- Skill agent: `~/workspace/custom-skills/aster-tts/SKILL.md`.

## Jalankan

```bash
./unduh-model.sh arbo          # 2,79 MB, bawaan HP
./unduh-model.sh tutur        # Nina+Omar FP32 + INT8 lokal
./unduh-model.sh supertonic    # 139 MiB
./unduh-model.sh gemma         # opsional: Gemma 3 270M IT (Gemma Terms, gated, tidak dibundel)
python3 app/server.py                          # PWA + cadangan POST /api/edge-tts, buka http://127.0.0.1:8899/
python3 -m http.server 8899 --directory app    # alternatif statis saja (tanpa cadangan edge-tts)
.venv/bin/python mcp/server.py                # MCP stdio untuk agent
```

Di HP: buka PWA, mesin Arbo langsung unduh kecil lalu offline. Supertonic unduh sekali 139 MiB lalu offline via ONNX Runtime Web WASM.

## AI teks opsional: Gemma 3 270M IT

Kartu unduh di PWA (bagian Status unduhan): status terpasang dideteksi asli dari Ollama lokal `127.0.0.1:11434`, tombol unduh memanggil `POST /api/pull` model `gemma3:270m-it-qat`, hapus memanggil `DELETE /api/delete`. Tanpa Ollama, tautan ke halaman resmi `google/gemma-3-270m-it` (gated) — pengguna menerima **Gemma Terms of Use** sendiri, bobot tidak dibundel. Alternatif llama.cpp: GGUF dari repo turunan resmi komunitas, lisensi Gemma tetap berlaku.
MCP jalan di laptop/PC (atau Termux bila wheel tersedia); agent mengatur mesin/suara lewat MCP.

## Lisensi

Lihat `LICENSES.md`.

## Uji semua varian suara (2027-01-01)

Kalimat sama untuk 13 varian: "Halo Rayhan, ini contoh suara Aster TTS dalam bahasa Indonesia." (lang=id, speed=1.0). Model di-warm-load dulu, jadi waktu buat = sintesis murni (bukan load). VM CPU 2 thread, `nice -n 10`, RAM sedang ketat karena pekerjaan paralel lain, jadi RTF di sini lebih lambat dari uji mesin tunggal sebelumnya. Audio: `output/voices/`, data mentah `output/voices/results.json`, skrip `output/voices/run_all_voices.py`. Semua 13 file hash unik, tidak senyap (RMS -26,1 s.d. -16,7 dBFS).

| No | Varian | File | Durasi audio (dtk) | Waktu buat (dtk) | RTF | Ukuran (byte) | Sample rate |
|---|---|---|---:|---:|---:|---:|---:|
| 1 | Arbo Nano Sam v3 Plus | `output/voices/01-arbo-default.wav` | 4.963 | 1.302 | 0.262 | 238.244 | 24.000 Hz |
| 2 | Supertonic 3 Plus F1 | `output/voices/02-supertonic-F1.wav` | 5.387 | 6.594 | 1.224 | 475.146 | 44.100 Hz |
| 3 | Supertonic 3 Plus F2 | `output/voices/03-supertonic-F2.wav` | 5.087 | 9.377 | 1.843 | 448.692 | 44.100 Hz |
| 4 | Supertonic 3 Plus F3 | `output/voices/04-supertonic-F3.wav` | 5.554 | 7.694 | 1.385 | 489.916 | 44.100 Hz |
| 5 | Supertonic 3 Plus F4 | `output/voices/05-supertonic-F4.wav` | 4.706 | 7.253 | 1.541 | 415.124 | 44.100 Hz |
| 6 | Supertonic 3 Plus F5 | `output/voices/06-supertonic-F5.wav` | 5.220 | 5.525 | 1.058 | 460.474 | 44.100 Hz |
| 7 | Supertonic 3 Plus M1 | `output/voices/07-supertonic-M1.wav` | 5.390 | 9.699 | 1.799 | 475.432 | 44.100 Hz |
| 8 | Supertonic 3 Plus M2 | `output/voices/08-supertonic-M2.wav` | 5.278 | 6.810 | 1.290 | 465.584 | 44.100 Hz |
| 9 | Supertonic 3 Plus M3 | `output/voices/09-supertonic-M3.wav` | 4.594 | 6.600 | 1.437 | 405.278 | 44.100 Hz |
| 10 | Supertonic 3 Plus M4 | `output/voices/10-supertonic-M4.wav` | 5.074 | 5.171 | 1.019 | 447.552 | 44.100 Hz |
| 11 | Supertonic 3 Plus M5 | `output/voices/11-supertonic-M5.wav` | 5.377 | 6.812 | 1.267 | 474.338 | 44.100 Hz |
| 12 | Tutur Nina v3.0 | `output/voices/12-tutur-nina.wav` | 4.331 | 11.133 | 2.571 | 191.020 | 22.050 Hz |
| 13 | Tutur Omar v3.1 | `output/voices/13-tutur-omar.wav` | 4.644 | 3.452 | 0.743 | 204.844 | 22.050 Hz |

## Lisensi
Kode AsterTTS: GNU LGPL-3.0 (lihat LICENSE). Model pihak ketiga diunduh pengguna sendiri; lihat LICENSES.md dan NOTICE. Skill di `skills/` (aster-tts, codemotion-agent-suite) bagian dari repo ini.
