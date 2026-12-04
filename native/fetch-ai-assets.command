#!/bin/bash
# One-time setup for PodFlow 4.0.54: downloads the three large AI files that
# Muse's connector cannot push (16 MB per-file limit) and pushes them to main.
#   - ONNX runtime WASM (21.6 MB) from jsDelivr
#   - whisper-base.en encoder (23.2 MB) and decoder (53.7 MB) from Hugging Face
set -e
cd "$(dirname "$0")/.."
git switch main
git pull --ff-only
mkdir -p vendor models/whisper-base.en/onnx models/mobilebert-uncased-mnli/onnx
echo "Downloading ONNX runtime (21.6 MB)..."
curl -L -o vendor/ort-wasm-simd-threaded.jsep.wasm "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/ort-wasm-simd-threaded.jsep.wasm"
echo "Downloading whisper-base.en encoder (23.2 MB)..."
curl -L -o models/whisper-base.en/onnx/encoder_model_quantized.onnx "https://huggingface.co/Xenova/whisper-base.en/resolve/main/onnx/encoder_model_quantized.onnx"
echo "Downloading whisper-base.en decoder (53.7 MB)..."
curl -L -o models/whisper-base.en/onnx/decoder_model_merged_quantized.onnx "https://huggingface.co/Xenova/whisper-base.en/resolve/main/onnx/decoder_model_merged_quantized.onnx"
check() { local size; size=$(stat -f%z "$1"); if [ "$size" -lt "$2" ]; then echo "ERROR: $1 looks incomplete ($size bytes). Aborting."; exit 1; fi; }
echo "Downloading mobilebert ad model (26.9 MB)..."
curl -L -o models/mobilebert-uncased-mnli/onnx/model_quantized.onnx "https://huggingface.co/Xenova/mobilebert-uncased-mnli/resolve/main/onnx/model_quantized.onnx"
check vendor/ort-wasm-simd-threaded.jsep.wasm 20000000
check models/whisper-base.en/onnx/encoder_model_quantized.onnx 22000000
check models/whisper-base.en/onnx/decoder_model_merged_quantized.onnx 50000000
check models/mobilebert-uncased-mnli/onnx/model_quantized.onnx 26000000
git add vendor models
git commit -m "Add self-hosted AI model files"
git push origin main
echo ""
echo "Done. Tell Muse the AI assets push finished."
