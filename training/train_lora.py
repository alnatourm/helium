#!/usr/bin/env python3
"""Optional LoRA fine-tuning script for Helium AI.

Trains a lightweight LoRA adapter on top of a small instruction-tuned model
(such as HuggingFaceTB/SmolLM2-360M-Instruct) using either CPU or GPU, then
saves the merged checkpoint ready for ONNX (web/mobile) or GGUF export.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import torch
from datasets import Dataset
from peft import LoraConfig, get_peft_model
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    DataCollatorForLanguageModeling,
    Trainer,
    TrainingArguments,
)


def load_jsonl_dataset(path: Path, tokenizer, max_length: int) -> Dataset:
    rows = []
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            messages = item.get("messages", [])
            if not messages:
                continue
            text = tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=False,
            )
            rows.append({"text": text})

    if not rows:
        raise ValueError(f"No valid chat examples found in {path}")

    raw_ds = Dataset.from_list(rows)

    def tokenize(batch):
        return tokenizer(
            batch["text"],
            truncation=True,
            max_length=max_length,
            padding="max_length",
        )

    return raw_ds.map(tokenize, batched=True, remove_columns=["text"])


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune a small Helium AI model with LoRA.")
    parser.add_argument(
        "--model",
        default="HuggingFaceTB/SmolLM2-360M-Instruct",
        help="Base Hugging Face model ID.",
    )
    parser.add_argument(
        "--data",
        type=Path,
        default=Path(__file__).with_name("dataset.jsonl"),
        help="Path to JSONL file with {'messages': [...]} rows.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("./helium-lora-out"),
        help="Output directory for LoRA adapter and merged model.",
    )
    parser.add_argument(
        "--device",
        choices=("cpu", "cuda", "auto"),
        default="cpu",
        help="Training device. CPU works for tiny models/datasets; use cuda for speed.",
    )
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--max-length", type=int, default=256)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=4)
    parser.add_argument("--merge", action="store_true", help="Also save a merged full model directory.")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    use_cuda = args.device == "cuda" or (args.device == "auto" and torch.cuda.is_available())
    dtype = torch.float16 if use_cuda else torch.float32

    print(f"Loading tokenizer and model: {args.model} (device={'cuda' if use_cuda else 'cpu'})")
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(args.model, torch_dtype=dtype)

    lora_config = LoraConfig(
        r=8,
        lora_alpha=16,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    dataset = load_jsonl_dataset(args.data, tokenizer, args.max_length)
    data_collator = DataCollatorForLanguageModeling(tokenizer=tokenizer, mlm=False)

    adapter_dir = args.output / "adapter"
    train_args = TrainingArguments(
        output_dir=str(args.output / "checkpoints"),
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        logging_steps=1,
        save_strategy="epoch",
        use_cpu=not use_cuda,
        fp16=use_cuda,
        report_to="none",
    )

    trainer = Trainer(
        model=model,
        args=train_args,
        train_dataset=dataset,
        data_collator=data_collator,
    )
    trainer.train()

    adapter_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(adapter_dir)
    tokenizer.save_pretrained(adapter_dir)
    print(f"Saved LoRA adapter to {adapter_dir}")

    if args.merge:
        merged_dir = args.output / "merged"
        merged_model = model.merge_and_unload()
        merged_dir.mkdir(parents=True, exist_ok=True)
        merged_model.save_pretrained(merged_dir)
        tokenizer.save_pretrained(merged_dir)
        print(f"Saved merged model to {merged_dir}")


if __name__ == "__main__":
    main()
