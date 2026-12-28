---
title: CosyVoice语音大模型
date: 2026-12-28
category: AI与技术
type: 网址
source: https://github.com/QwenAudio/CosyVoice
tags: [CosyVoice, TTS, 语音合成, 语音克隆, 多语言, 开源模型]
---

# CosyVoice语音大模型

## 一句话摘要
> 一个基于大语言模型的多语言语音合成系统（Fun-CosyVoice 3.0 / CosyVoice 2.0 / 1.0）：覆盖 9 种语言、18+ 中文方言，零样本音色克隆、指令控制情绪语速，双向流式延迟低至 150ms。

## 原文 / 原始资料

原网址：<https://github.com/QwenAudio/CosyVoice>

<details>
<summary>展开查看：仓库速览</summary>

| 项 | 值 |
|---|---|
| 仓库 | `QwenAudio/CosyVoice` |
| 描述 | Multi-lingual large voice generation model, providing inference, training and deployment full-stack ability |
| Star / Fork | 25,017 / 2,893 |
| 语言 / 许可 | Python / Apache-2.0 |
| 创建 / 最近推送 | 2024-07-03 / 2026-12-11 |
| 首页 | https://funaudiollm.github.io/cosyvoice3 |
| 版本 | Fun-CosyVoice 3.0（0.5B）· CosyVoice 2.0 · CosyVoice 1.0 |
| 依赖环境 | Conda + Python 3.10，`pip install -r requirements.txt` |

</details>

<details>
<summary>展开查看：README 摘录（逐字照录）</summary>

**Fun-CosyVoice 3.0 是什么**

> **Fun-CosyVoice 3.0** is an advanced text-to-speech (TTS) system based on large language models (LLM), surpassing its predecessor (CosyVoice 2.0) in content consistency, speaker similarity, and prosody naturalness. It is designed for zero-shot multilingual speech synthesis in the wild.

**语言覆盖**

> - **Language Coverage**: Covers 9 common languages (Chinese, English, Japanese, Korean, German, Spanish, French, Italian, Russian), 18+ Chinese dialects/accents (Guangdong, Minnan, Sichuan, Dongbei, Shan3xi, Shan1xi, Shanghai, Tianjin, Shandong, Ningxia, Gansu, etc.) and meanwhile supports both multi-lingual/cross-lingual zero-shot voice cloning.

**流式与延迟**

> - **Bi-Streaming**: Support both text-in streaming and audio-out streaming, and achieves latency as low as 150ms while maintaining high-quality audio output.

**指令控制**

> - **Instruct Support**: Supports various instructions such as languages, dialects, emotions, speed, volume, etc.

**发音修复与文本归一化**

> - **Pronunciation Inpainting**: Supports pronunciation inpainting of Chinese Pinyin and English CMU phonemes, providing more controllability and thus suitable for production use.

> - **Text Normalization**: Supports reading of numbers, special symbols and various text formats without a traditional frontend module.

**免责声明**

> The content provided above is for academic purposes only and is intended to demonstrate technical capabilities. Some examples are sourced from the internet. If any content infringes on your rights, please contact us to request its removal.

</details>
