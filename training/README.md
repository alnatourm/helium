# Helium AI — Optional LoRA Fine-Tuning Kit

You **do not** need to train Helium just to add new skills—use the **Skills** tab in the web app (`SKILL.md` / JSON) for instant updates without retraining.

Use this folder when you want to customize Helium's **style, language, or built-in behavior** by fine-tuning a small open-weight base model.

## 1. Install dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 2. Edit your dataset

Add chat examples to [`dataset.jsonl`](./dataset.jsonl) using the format:

```json
{"messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}, {"role": "assistant", "content": "..."}]}
```

## 3. Train on CPU (tiny experiments) or free cloud GPU (faster)

```bash
# CPU (no GPU needed — works for SmolLM2-135M/360M with small datasets)
python3 train_lora.py --model HuggingFaceTB/SmolLM2-135M-Instruct --device cpu --epochs 2 --merge

# GPU (Colab / Kaggle / local CUDA)
python3 train_lora.py --model HuggingFaceTB/SmolLM2-360M-Instruct --device cuda --epochs 3 --merge
```

## 4. Export for Web / Mobile (ONNX)

```bash
pip install "optimum[onnxruntime]"
optimum-cli export onnx --model ./helium-lora-out/merged --task text-generation-with-past ./helium-onnx
```

Then push `./helium-onnx` to a Hugging Face repo (with an `onnx/` subfolder) and paste the repo ID into the **Custom Hugging Face ONNX model ID** field inside Helium's **Model & Runtime** tab.

## 5. Export for Native Mobile / Desktop CPU (`llama.cpp` GGUF)

Convert the merged Hugging Face directory to GGUF (`Q4_K_M`) using `llama.cpp`'s `convert_hf_to_gguf.py` and `llama-quantize` to run inside native Android/iOS or CLI apps.
