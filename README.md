# Helium AI

A **small, general-purpose local AI assistant** with a **modular skill system** that runs on **CPU, mobile, and web**—no GPU or backend server required.

## What's included

- **Mobile-first Progressive Web App (PWA)** — responsive desktop & phone UI with light/dark themes, offline app shell caching (`sw.js`), and installable manifest (`manifest.json`).
- **Modular Skill Engine (`skills.js`)** — safe, zero-`eval` tool router + portable `SKILL.md` / JSON knowledge skills:
  - **Built-in tools** (instant, offline, zero download): Calculator, Unit Converter, Date & Time, Local Memory & Notes, Quick Checklist.
  - **Custom Knowledge Skills**: add, edit, toggle, delete, import, and export skills right in the browser without retraining.
- **Local CPU LLM Worker (`worker.js`)** — runs quantized open-weight models directly in the browser via WebAssembly (`@huggingface/transformers` v4), with streaming tokens and browser caching for offline reuse:
  - `SmolLM2 135M` (ultra-light mobile)
  - `SmolLM2 360M` (recommended balanced default)
  - `LFM2 350M` (fast compact edge model)
  - `Qwen3 0.6B` (strongest multilingual reasoning)
  - Optional custom Hugging Face ONNX model ID & optional WebGPU toggle.
- **Optional LoRA Training Kit (`training/`)** — fine-tune a small base model on CPU or free cloud GPU (`train_lora.py`) and export to ONNX (web/mobile) or GGUF (`llama.cpp`).

## Run locally

Serve the folder over HTTP (required for ES modules, Web Workers, and PWA features):

```bash
cd /home/antigravity/helium-ai
python3 -m http.server 8080
```

Then open `http://localhost:8080` on desktop, or open your computer's LAN IP from your phone on the same Wi-Fi network. For full mobile installation ("Add to Home Screen") and offline Service Worker caching, host the static files over HTTPS (e.g., GitHub Pages, Cloudflare Pages, or Netlify).

## Architecture

```text
helium-ai/
├── index.html          # Mobile-first PWA shell (Chat, Skills, Model views)
├── styles.css          # Warm alabaster + mineral teal design system (light/dark)
├── app.js              # UI state, chat streaming, skill CRUD, model presets
├── skills.js           # Safe math parser, built-in tools, router, SKILL.md parser
├── worker.js           # Local CPU (WASM) / WebGPU Transformers.js v4 worker
├── manifest.json       # PWA install metadata
├── sw.js               # Offline app-shell service worker
├── icon.svg            # Geometric Helium logo mark
└── training/
    ├── train_lora.py   # LoRA fine-tuning script (CPU / GPU)
    ├── dataset.jsonl   # Starter chat dataset
    ├── requirements.txt
    └── README.md
```
