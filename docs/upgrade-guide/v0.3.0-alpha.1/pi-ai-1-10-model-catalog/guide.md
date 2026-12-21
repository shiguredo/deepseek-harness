---
kind: upgrade-guide
description: "The pi-ai 1.10.0 catalog removes 41 chat model IDs, adds GPT-6.3 Astra, and changes OpenRouter model capacities."
---

# pi-ai 1.10.0 model catalog changes

English | [中文](guide.zh.md)

## Change

The pi-ai dependency changes from 1.9.0 to 1.10.0. Its catalog removes 41 chat model IDs and adds 33 on the providers DSH lists, including `gpt-6.3-astra` on `azure`, `openai`, `openai-codex`, `opencode`, `openrouter`, and `vercel-ai-gateway`. Stored `modelOverrides` for a removed ID report missing-catalog diagnostics; new overrides are rejected. Explicit `models` entries lose their catalog defaults.

| Provider | Removed model IDs |
|---|---|
| `github-copilot` | `claude-fable-5`, `gemini-3.8-flash`, `gemini-4-argon`, `grok-4.6`, `kimi-k3` |
| `huggingface` | `Qwen/Qwen2.5-Coder-32B-Instruct`, `Qwen/Qwen2.5-VL-72B-Instruct`, `deepseek-ai/DeepSeek-R1-0528`, `deepseek-ai/DeepSeek-V3-0324`, `google/gemma-3-4b-it`, `meta-llama/Llama-3.2-3B-Instruct`, `meta-llama/Llama-4-Scout-17B-16E-Instruct` |
| `opencode` | `flint-40b-free`, `tinsel-alpha-free` |
| `openrouter` | `liquid/d1.2-ultra`, `openai/gpt-5-image`, `openai/gpt-5-mini:batch`, `openai/gpt-5-nano:batch`, `openai/gpt-5-pro`, `openai/gpt-5-pro:batch`, `openai/gpt-5:batch`, `openai/o3`, `openai/o3-pro`, `openai/o3:batch`, `particle-ai/particle-1:free`, `tencent/hy3` |
| `radius` | `balanced`, `cheap`, `claude-opus-4-5`, `gemini-4-argon`, `precise` |
| `vercel-ai-gateway` | `openai/gpt-5-batch`, `openai/gpt-5-fast`, `openai/gpt-5-mini-batch`, `openai/gpt-5-mini-fast`, `openai/gpt-5-nano-batch`, `openai/gpt-5-pro`, `openai/gpt-5-pro-batch`, `openai/o3`, `openai/o3-fast`, `openai/o3-pro` |

Catalog `maxTokens` changes for 10 `openrouter` models: `deepseek/deepseek-v4.1-flash`, `deepseek/deepseek-v4.1-flash-1017`, `google/gemini-4-argon:batch`, `openai/gpt-5-mini`, `openai/gpt-5-nano`, `qwen/qwen3-next-80b-a3b-instruct`, `qwen/qwen3.5-397b-a17b`, `stepfun/step-5`, `tencent/hy4`, and `z-ai/glm-5.3-flash`; `nvidia/nemotron-3.5-lightning` and `stepfun/step-5` also change `contextWindow`. Explicit overrides still take precedence.

## Migration

1. Start the profile and open Settings → Models. Replace each removed ID with a model the provider lists, and confirm `gpt-6.3-astra` appears on the providers that should serve it.
2. Update selections in `cordis.patch.yml`, preset patches, and affected Sessions. Remove obsolete `providers.<provider>.modelOverrides.<id>` entries and replace removed IDs in `providers.<provider>.models` lists. See the [configuration reference](../../../../packages/llm/llm-pi-ai/README.md).
3. Review capacity overrides for the models listed above against the endpoint's supported values.
4. Start the profile again, confirm the model has no configuration diagnostic, and send a short prompt.
