---
title: TailRemote远程桌面
date: 2026-12-14
category: 开发与运维
type: 网址
source: https://github.com/LewisOrton/tailremote/blob/main/docs/i18n/README.zh-CN.md
tags: [远程桌面, Tailscale, WebRTC, 浏览器远控, 自托管, C]
---

# TailRemote远程桌面

## 一句话摘要
> 一个 0.5 MB 的原生远程桌面宿主端：装在 macOS / Windows / Omarchy 上用任意浏览器直连，走 Tailscale 或局域网的 P2P WebRTC，最高 120fps 硬件 HEVC，无需装观看端、无需云端账号。

## 原文 / 原始资料

原网址：<https://github.com/LewisOrton/tailremote/blob/main/docs/i18n/README.zh-CN.md>

<details>
<summary>展开查看：仓库速览</summary>

| 项 | 值 |
|---|---|
| 仓库 | `LewisOrton/tailremote`（TailRemote） |
| 描述 | 0.5 MB native remote desktop (mac+win+linux/omarchy), ultra-low-latency, butter smooth, built on Tailscale |
| Star / Fork | 3,464 / 263 |
| 语言 / 许可 | C / AGPL-3.0 |
| 创建 / 最近推送 | 2026-12-02 / 2026-12-14 |
| 官网 / 文档 | https://tailremote.com/zh · https://tailremote.com/zh/docs |
| 宿主端支持 | macOS 13+（Apple Silicon）、Windows 10/11 x64、Omarchy（Arch Linux · Hyprland x86_64） |
| 观看端 | 任意浏览器（无需安装） |
| 安装包体积 | macOS 0.50 MB · Windows 0.47 MB · Omarchy ~293 KB |

</details>

<details>
<summary>展开查看：README 摘录（逐字照录）</summary>

**主张**

> 现代浏览器早已原生支持 WebRTC 硬件 HEVC 解码，你的设备之间也早已有了加密的 WireGuard 隧道。但远程桌面软件依然要求你安装上百 MB 的 Electron 客户端、注册云端账号、经过第三方中转服务器。

> **TailRemote 就是那块缺失的 0.5 MB 原生宿主端。** 在 macOS、Windows 或 Omarchy（Arch Linux · Hyprland）上安装后，用任意电脑、iPad 或手机浏览器打开链接或扫码即可直连 - 最高 120fps，端到端 P2P。

**连接方式**

> 2. **开启 HTTPS Certificates** - 在 [Tailscale 控制台](https://login.tailscale.com/admin/dns) 开启 HTTPS 证书；或切换为**局域网 / VPN** 模式，兼容本地局域网、Headscale、NetBird、ZeroTier 或自建 WireGuard。

> 3. **打开即连** - 在任意浏览器访问 `https://<你的主机名>.ts.net:7443`，或直接扫描 TailRemote 窗口中的二维码；无需安装 TailRemote 观看端（Tailscale 模式需观看设备已接入 tailnet，局域网 / VPN 模式直接打开）。

**防火墙要求**

> **严格的 Tailscale 权限 / 防火墙：** Web 界面使用 `tcp:7443`，WebRTC 媒体使用临时点对点 UDP（`udp:*`）。请同时放行观看端到宿主端的这两个通道，避免 ICE 卡在 `checking`。

**自研协议栈**

> **自研纯 C WebRTC 引擎（`TailRTC`）** - 以精巧的 C11 协议栈（[`tailrtc/`](../../tailrtc/README.md)）替代庞大的 Google `libwebrtc`，支持硬件 HEVC/H.264 视频（`VideoToolbox`、NVENC、AMF、QuickSync、VA-API）、Opus 音频（macOS 使用 Apple `AudioToolbox`，Windows 与 Linux 使用内置 `TailOpus`）、拥塞控制与数据通道，将签名后的 macOS `.dmg` 压到 **`0.50 MB`**。

**作者划的边界（不支持什么）**

> | **HDR / 4:4:4 / 手柄串流** | 不支持（专注 4:2:0 SDR 桌面） |

> | **零门槛协助非技术用户** | 不支持（需 Tailscale 或局域网/VPN） |

**开源方式**

> TailRemote 是一个**有主见的开源（非开放贡献）项目**，代码库采用洁净室方式维护，因此不需要也不接受外部 Pull Request 以及代码补丁或实现建议（外部 PR 会自动关闭）。

</details>
