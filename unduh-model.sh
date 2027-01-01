#!/usr/bin/env bash
# Unduh model per mesin: ./unduh-model.sh [arbo|tutur|supertonic|gemma|semua]
# gemma = Gemma 3 270M IT opsional, Gemma Terms of Use (bukan Apache), gated:
# pengguna menerima ketentuan sendiri + token HF miliknya, bobot tidak dibundel.
set -euo pipefail
cd "$(dirname "$0")"
pilih="${1:-arbo}"

unduh_arbo() {
  mkdir -p model-arbo; cd model-arbo
  B=https://huggingface.co/arbo-team/arbo-nano-sam-24k/resolve/main
  for f in arbo_nano_sam_plus_int8.onnx arbo_nano_sam_plus_int8.pdn tokenizer.json SHA256SUMS.txt; do
    [ -s "$f" ] || curl -L --retry 3 -o "$f" "$B/$f"
  done
  cd ..
}
unduh_supertonic() {
  mkdir -p model/voice_styles; cd model
  INT8=https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/main
  ARSIP=https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/main
  for f in duration_predictor.int8.onnx text_encoder.int8.onnx vector_estimator.int8.onnx vocoder.int8.onnx tts.json unicode_indexer.bin voice.bin LICENSE; do
    [ -s "$f" ] || curl -L --retry 3 -o "$f" "$INT8/$f"
  done
  [ -s unicode_indexer.json ] || curl -L --retry 3 -o unicode_indexer.json "$ARSIP/onnx/unicode_indexer.json"
  for v in F1 F2 F3 F4 F5 M1 M2 M3 M4 M5; do
    [ -s "voice_styles/$v.json" ] || curl -L --retry 3 -o "voice_styles/$v.json" "$ARSIP/voice_styles/$v.json"
  done
  cd ..
}
unduh_tutur() {
  mkdir -p model-tutur; cd model-tutur
  for spec in "arbotts-nina-v3 arbotts_v3_nina_fp32.onnx" "arbotts-nina-v3 arbotts_v3_nina_fp32.onnx.json" "arbotts-omar-v3 arbotts_v3_omar_fp32.onnx" "arbotts-omar-v3 arbotts_v3_omar_fp32.onnx.json"; do
    set -- $spec
    [ -s "$2" ] || curl -L --retry 3 -o "$2" "https://huggingface.co/arbo-team/$1/resolve/main/$2"
  done
  # verifikasi checksum resmi (SHA256SUMS.txt di folder ini)
  echo "27c8d32d25c6ac85aad9e924533ba3d2fde307f9ac380ec43b47f2027b312e68  arbotts_v3_nina_fp32.onnx" | sha256sum -c -
  echo "1eedc8adf9c65f6847a76e73b27c96d8c5c4377bd1e174df97fe920513427837  arbotts_v3_omar_fp32.onnx" | sha256sum -c -
  cd ..
  # INT8 lokal 19,3 MB/suara (dari 60,57 MB FP32) bila onnx tersedia di .venv
  if .venv/bin/python -c "import onnx" 2>/dev/null; then
    .venv/bin/python - <<'PYEOF'
from onnxruntime.quantization import quantize_dynamic, QuantType
for v in ("nina", "omar"):
    quantize_dynamic(f"model-tutur/arbotts_v3_{v}_fp32.onnx",
                     f"model-tutur/arbotts_v3_{v}_int8.onnx",
                     weight_type=QuantType.QInt8)
    print("INT8", v, "siap")
PYEOF
  else
    echo "Catatan: paket onnx belum ada (.venv/bin/pip install onnx) — MCP memakai FP32 60,57 MB/suara."
  fi
}
unduh_gemma() {
  # Jalur 1 (disarankan): Ollama resmi, QAT. Jalur 2: HF gated google/gemma-3-270m-it
  # dengan HF_TOKEN milik pengguna sendiri sesudah menerima Gemma Terms di
  # https://huggingface.co/google/gemma-3-270m-it — token tidak pernah disimpan di sini.
  if command -v ollama >/dev/null 2>&1; then
    ollama pull gemma3:270m-it-qat
    echo "Gemma 3 270M IT QAT terpasang di Ollama. Jalankan: ollama run gemma3:270m-it-qat"
    echo "Hapus: ollama rm gemma3:270m-it-qat"
  elif [ -n "${HF_TOKEN:-}" ]; then
    mkdir -p model-gemma
    for f in config.json generation_config.json model.safetensors tokenizer.json tokenizer.model; do
      [ -s "model-gemma/$f" ] || curl -L --retry 3 -H "Authorization: Bearer $HF_TOKEN" \
        -o "model-gemma/$f" "https://huggingface.co/google/gemma-3-270m-it/resolve/main/$f" || true
    done
    echo "Bobot Gemma di model-gemma/ (lisensi Gemma Terms of Use). Jalan lokal: llama.cpp GGUF / transformers."
    echo "Hapus: rm -rf model-gemma"
  else
    echo "Gemma 3 270M IT bersifat gated (Gemma Terms of Use, bukan Apache)."
    echo "1) Terima ketentuan di https://huggingface.co/google/gemma-3-270m-it"
    echo "2) Pasang Ollama lalu: ollama run gemma3:270m-it-qat"
    echo "   atau: HF_TOKEN=<token milikmu> ./unduh-model.sh gemma"
    exit 1
  fi
}
case "$pilih" in
  arbo) unduh_arbo ;;
  tutur) unduh_tutur ;;
  supertonic) unduh_supertonic ;;
  gemma) unduh_gemma ;;
  semua) unduh_arbo; unduh_tutur; unduh_supertonic ;;
  *) echo "Pilihan: arbo|tutur|supertonic|gemma|semua"; exit 1 ;;
esac
echo "Selesai: $pilih"
