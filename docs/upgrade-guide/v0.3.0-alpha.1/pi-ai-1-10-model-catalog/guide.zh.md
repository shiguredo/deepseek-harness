---
kind: upgrade-guide
description: "pi-ai 1.10.0 目录移除了 41 个聊天模型 ID，新增 GPT-6.3 Astra，并改变了部分 OpenRouter 模型的容量。"
---

# pi-ai 1.10.0 模型目录变更

[English](guide.md) | 中文

## 变更

pi-ai 依赖从 1.9.0 升级到 1.10.0。在 DSH 列出的提供商中，其目录移除了 41 个聊天模型 ID，新增 33 个，其中包括 `azure`、`openai`、`openai-codex`、`opencode`、`openrouter` 与 `vercel-ai-gateway` 上的 `gpt-6.3-astra`。针对已移除 ID 保存的 `modelOverrides` 会报告目录条目缺失诊断；新的覆盖配置会被拒绝。显式 `models` 条目会失去目录默认值。

| 提供商 | 已移除的模型 ID |
|---|---|
| `github-copilot` | `claude-fable-5`、`gemini-3.8-flash`、`gemini-4-argon`、`grok-4.6`、`kimi-k3` |
| `huggingface` | `Qwen/Qwen2.5-Coder-32B-Instruct`、`Qwen/Qwen2.5-VL-72B-Instruct`、`deepseek-ai/DeepSeek-R1-0528`、`deepseek-ai/DeepSeek-V3-0324`、`google/gemma-3-4b-it`、`meta-llama/Llama-3.2-3B-Instruct`、`meta-llama/Llama-4-Scout-17B-16E-Instruct` |
| `opencode` | `flint-40b-free`、`tinsel-alpha-free` |
| `openrouter` | `liquid/d1.2-ultra`、`openai/gpt-5-image`、`openai/gpt-5-mini:batch`、`openai/gpt-5-nano:batch`、`openai/gpt-5-pro`、`openai/gpt-5-pro:batch`、`openai/gpt-5:batch`、`openai/o3`、`openai/o3-pro`、`openai/o3:batch`、`particle-ai/particle-1:free`、`tencent/hy3` |
| `radius` | `balanced`、`cheap`、`claude-opus-4-5`、`gemini-4-argon`、`precise` |
| `vercel-ai-gateway` | `openai/gpt-5-batch`、`openai/gpt-5-fast`、`openai/gpt-5-mini-batch`、`openai/gpt-5-mini-fast`、`openai/gpt-5-nano-batch`、`openai/gpt-5-pro`、`openai/gpt-5-pro-batch`、`openai/o3`、`openai/o3-fast`、`openai/o3-pro` |

`openrouter` 的 10 个模型的目录 `maxTokens` 有变化：`deepseek/deepseek-v4.1-flash`、`deepseek/deepseek-v4.1-flash-1017`、`google/gemini-4-argon:batch`、`openai/gpt-5-mini`、`openai/gpt-5-nano`、`qwen/qwen3-next-80b-a3b-instruct`、`qwen/qwen3.5-397b-a17b`、`stepfun/step-5`、`tencent/hy4` 和 `z-ai/glm-5.3-flash`；`nvidia/nemotron-3.5-lightning` 与 `stepfun/step-5` 的 `contextWindow` 也有变化。显式覆盖配置仍然优先。

## 迁移

1. 启动配置并打开设置 → 模型。把每个已移除的 ID 换成该提供商列出的模型，并确认应在对应提供商上出现的 `gpt-6.3-astra` 已经出现。
2. 更新 `cordis.patch.yml`、预设补丁和受影响 Session 中的选择。删除过时的 `providers.<provider>.modelOverrides.<id>` 条目，并替换 `providers.<provider>.models` 列表中的已移除 ID。参见[配置参考](../../../../packages/llm/llm-pi-ai/README.zh.md)。
3. 对照端点支持的值，检查上面所列模型的容量覆盖配置。
4. 再次启动配置，确认模型没有配置诊断，并发送一条简短提示词。
