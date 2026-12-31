<p align="center">
  <img src="build/icon.png" alt="JAV Shelf Logo" width="88" height="88" />
</p>

<h1 align="center">JAV Shelf</h1>

<p align="center">
  基于 Electron 的本地日系影片管理桌面应用（当前官方预构建仅提供 Windows x64）<br/>
  严格只读原文件 · 多移动硬盘离线管理 · 智能联网刮削 · 演员资料库 · 外部播放器联动 · 手机局域网直连
</p>

<p align="center">
  <a href="https://github.com/kangjian-haha/jav-shelf/releases/latest">
    <img src="https://img.shields.io/github/v/release/kangjian-haha/jav-shelf?style=flat-square&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/kangjian-haha/jav-shelf/actions/workflows/build-windows.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/kangjian-haha/jav-shelf/build-windows.yml?style=flat-square&label=Windows%20Build" alt="Build Windows Installer" />
  </a>
  <img src="https://img.shields.io/badge/Releases-Windows%20x64-0078D4?style=flat-square" alt="Releases" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522-339933?style=flat-square" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="https://github.com/kangjian-haha/jav-shelf/releases/latest"><b>前往下载最新版本 (.exe)</b></a>
  ·
  <a href="#核心特性">核心特性</a>
  ·
  <a href="#平台支持说明">平台支持说明</a>
  ·
  <a href="#安装与使用">安装与使用</a>
  ·
  <a href="#本地开发与打包">本地开发与打包</a>
</p>

---

## 简介

**JAV Shelf** 是一款基于 **Electron + Fastify + React + `node:sqlite`** 构建的本地片库管理桌面应用。它以“零改动原文件、零 C++ 编译依赖、多盘离线可用”为设计原则，将分散在本地磁盘和多块移动硬盘中的影片整理成可搜索、可刮削、可局域网串流的私人海报墙。

应用核心能力本身基于 Electron 跨平台运行，当前官方打包与 Release 发布仅针对 **Windows x64**，并针对 Windows 做了卷序列号重连、PotPlayer 联动与无边框标题栏等专项适配。

---

## 核心特性

### 1. 严格只读与多移动硬盘管理
- **零改动原文件**：绝不移动、绝不重命名你的原始视频与字幕文件；所有封面、剧照、头像与 SQLite 数据库均保存在独立数据目录。
- **卷序列号自动重连**：自动记录 Windows 卷标与卷序列号，移动硬盘插拔导致盘符变化时仍可自动重新关联。
- **离线片库浏览**：拔掉硬盘后依然可以浏览海报墙、查看演员与影片详情、搜索筛选与编辑元数据。
- **目录与去重工具**：内置文件夹浏览器与重复影片检测面板，方便排查重复收藏与整理多盘库存。

### 2. 海报墙、主题与数据看板
- **双层外观主题系统**：内置 6 种底色主题（`纯净曜黑`、`午夜深蓝`、`柔和石墨`、`暖棕暗室`、`深海蓝灰`、`极简浅白`）和 8 种强调色预设（同时支持自定义 HEX 色值）。
- **精致交互体验**：自定义无边框标题栏、自定义下拉组件、流畅过渡动效与响应式海报墙。
- **统计看板与随机挑片**：展示片库总量、容量与分布统计，支持“随机挑片”快速决定观看内容。

### 3. 智能联网刮削与 JavDB 增强
- **智能番号识别**：支持 `SSIS-001`、`FC2-PPV-xxxxxx`、多段 `CD1/CD2`、中字 `-C`、4K 等常见命名规则，同时兼容读取本地已有 `.nfo`。
- **多源与代理支持**：支持 **JavBus**、**JavDB** 与自定义 JSON 数据源优先级配置，支持 HTTP / SOCKS5 代理、队列刮削、高清封面升级与 FFmpeg 自动截帧兜底。
- **JavDB 专门增强**（v1.1.1）：
  - 优先提取女优信息并解析 `.origin-title` 原标题，过滤 `#preview-video` 干扰链接，支持 FC2-PPV → FC2 查询回退。
  - 自动识别 HTTP 200 登录跳转页面、地区/版权屏蔽与请求限流，减少无效重试。
  - 支持镜像域名 Cookie 自动适配，并在刮削面板内置 **在线番号试爬** 工具。
  - 支持直接输入 `/v/xxxx` 路径或完整详情页 URL（保留大小写）绕过搜索直爬。

### 4. 演员资料库、手动编辑与油猴助手
- **演员墙与资料抓取**：支持演员档案页，可从 JavBus / Wikipedia 抓取资料，内置 **Gfriends** 头像批量同步与多源头像选择器。
- **演员与分类治理**：支持演员合并、片商/标签等分类合并，保持片库整洁。
- **手动编辑与封面上传**：支持在详情页直接编辑影片元数据、上传本地封面或按新番号重新刮削。
- **内置油猴脚本助手**：可在设置页一键生成并安装适配本地服务地址的 `jav-shelf-helper.user.js`（支持 Tampermonkey / Violentmonkey）。在 **JavBus / JavDB / MissAV / Jable** 浏览时自动标注已入库影片（含 4K/中字/硬盘信息）、一键隐藏已入库条目，并可在详情页直连本地 PotPlayer 播放或打开文件位置。

### 5. 多端播放与手机局域网直连
- **PC 端外部播放器**：默认一键调用 **PotPlayer**（自动检测路径），也可切换 MPV / VLC / 系统默认程序。
- **内置网页播放器**：支持自动发现同目录外挂字幕（`.vtt` / `.srt` / `.ass` / `.ssa`）并转码加载、自动断点续播、`0.75x–2x` 倍速播放，以及长按右方向键（`→`）临时 `2x` 快进。
- **手机局域网扫码观看**：内置 Fastify 流媒体服务与二维码弹窗；同 Wi-Fi 下手机扫码即可打开触屏版海报墙，支持 HTTP Range 拖拽播放、唤起手机外部播放器（VLC / nPlayer / Infuse）与可选 FFmpeg 实时转封装。
- **系统托盘后台驻留**：关闭窗口时最小化到系统托盘，随时供手机与油猴脚本连接。

### 6. 独立数据目录与便携模式
- **自定义数据目录**：默认使用 `<userData>/library-data`（引导配置保存于 `<userData>/bootstrap.json`）；可在设置页自定义路径并安全执行 WAL checkpoint 数据迁移后重启生效。
- **便携版自动发现**：绿色便携版会自动检测可执行文件同级的 `JAV-Shelf-Data` 目录，方便随盘携带。

---

## 平台支持说明

| 平台 | 预构建安装包 | 核心功能（海报墙 / 刮削 / 演员库 / 网页播放 / 局域网串流） | 备注 |
| --- | --- | --- | --- |
| **Windows x64** | 官方提供（`setup.exe` / `portable.exe`） | 完整支持 | 已专项适配卷序列号自动重连、PotPlayer 默认联动、自定义无边框标题栏 |
| **macOS / Linux** | 暂未提供（需自行从源码运行或打包） | 基础支持 | 已包含文件定位/目录打开/系统默认播放的平台分支；磁盘 UUID 自动重连与自定义标题栏目前仅在 Windows 启用，默认外部播放器可改用 MPV / VLC / 系统默认程序 |

---

## 安装与使用

前往 [Releases 页面](https://github.com/kangjian-haha/jav-shelf/releases/latest) 下载 Windows x64 构建产物：

| 文件 | 说明 |
| --- | --- |
| `JAV-Shelf-<version>-x64-setup.exe` | 标准 Windows 安装包（支持自定义安装路径、桌面与开始菜单快捷方式） |
| `JAV-Shelf-<version>-x64-portable.exe` | 绿色免安装便携版（自动识别同级 `JAV-Shelf-Data` 数据目录） |

> **提示**：安装包目前未做商业代码签名，若 Windows SmartScreen 弹出提示，点击“更多信息 → 仍要运行”即可。

### 刮削实用建议（JavDB）
1. 在设置中配置可用的 HTTP / SOCKS5 代理节点（建议使用干净 IP）。
2. 在桌面端点击一次 **登录 JavDB**，可有效避免访客 `/search` 接口约 5–6 次后的频率限制。
3. 批量刮削时建议将请求间隔设置为 `2000–3000 ms`。
4. 若个别番号通过搜索无法命中，可在“在线番号试爬”或重刮弹窗中直接粘贴完整详情页链接（例如 `/v/GZQpGJ`）进行直爬。

---

## 插件中心与视频转换

AI 字幕、AI 翻译、视频预览、文件去重和资源管理尚未实现，详见[插件路线图](https://github.com/kangjian-haha/jav-shelf-plugins/blob/main/ROADMAP.md)。

Windows x64 桌面端可在侧栏「插件中心」按需安装 FFmpeg 视频工具。软件默认不下载 FFmpeg。可以在线安装、导入指定的离线 ZIP，或关联本机已有的 `ffmpeg.exe` 与同目录的 `ffprobe.exe`。

- 启用后，在影片详情选择具体文件，点击「视频工具」。也可以在插件中心点「添加任务」批量选择视频。
- 可转为 H.264 / H.265，设置分辨率上限、画质和编码器，也能仅转封装、提取第一条音轨或第一条内嵌文字字幕。硬件编码需要匹配的显卡、驱动和编码器。
- 转码和转封装保留首条视频及可用的首条音轨。输出目录由用户选择，不覆盖已有文件。输出到开启自动监听的片库目录后，符合扫描条件的文件会按原规则入库。
- 队列逐个执行，支持取消。关闭窗口到托盘后任务继续，完全退出会停止任务并清除本次队列记录。
- 托管安装存放在桌面端用户数据目录的 `plugins` 下。停用后隐藏转码入口，卸载只移除托管程序。原有设置中显式配置的 FFmpeg / FFprobe 路径仍优先用于扫描、截帧和兼容播放。

内置清单位于 [electron/plugins.json](./electron/plugins.json)。未打包的桌面端可直接与同级的 `jav-shelf-plugins` 仓库联调。安装版通过「检查更新」读取该仓库的公开清单，安装过程按 SHA-256 校验 [FFmpeg-Builds 发布的 ZIP](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases)。局域网浏览器不提供本机插件操作权限。

---

## 项目结构

```text
jav-shelf/
├── electron/               # Electron 主进程、托盘、JavDB 登录 Cookie 与 Preload
├── server/                 # Fastify 本地 API 与局域网流媒体服务
│   ├── db/                 # node:sqlite 数据库与 Repository 层
│   ├── player/             # 外部播放器检测与唤起 (PotPlayer / MPV / VLC)
│   ├── routes/             # API 路由与视频流 / 字幕路由
│   ├── scanner/            # 盘符/卷序列号识别、文件扫描、番号解析、NFO 与 FFprobe
│   ├── scraper/            # JavBus / JavDB / 自定义 JSON 刮削、演员资料与 Gfriends 头像
│   └── utils/              # 路径与引导配置、字幕转换、封面升级、油猴脚本生成
├── web/                    # React 19 + TypeScript + Vite 前端（桌面与手机自适应）
│   └── src/
│       ├── api/            # 前端 API 客户端
│       ├── components/     # 海报墙、详情页、播放器、演员库、刮削队列、设置面板等
│       ├── styles/         # 设计令牌与组件样式
│       └── themes/         # 6 种底色主题与 8 种强调色预设
├── tests/                  # Vitest 自动化测试（爬虫、解析、字幕、合并、API 等）
├── build/                  # 应用图标资源
└── .github/workflows/      # GitHub Actions Windows 自动打包与 Release 发布
```

---

## 本地开发与打包

环境要求：**Node.js 22+**（直接使用内置 `node:sqlite`，无需额外编译 C++ 模块）。

```bash
# 1. 在项目根目录安装依赖
npm install

# 2. 开发模式（并发启动后端与 Vite 前端热更新）
npm run dev

# 3. 启动 Electron 桌面开发模式
npm run dev:electron

# 4. 类型检查与自动化测试
npm run typecheck
npm test

# 5. 构建全端产物（web / server / electron）
npm run build

# 6. 打包 Windows x64 安装包与便携版
npm run dist:win
```

打包产物位于 `release/` 目录下：
- `JAV-Shelf-<version>-x64-setup.exe`
- `JAV-Shelf-<version>-x64-portable.exe`

### 通过 GitHub Actions 自动打包
仓库内置 [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)，支持两种触发方式：
- 推送 `v*` 标签（如 `git tag v1.1.1 && git push origin v1.1.1`）：自动执行类型检查、测试、打包并发布 GitHub Release。
- 在 GitHub **Actions** 页面手动触发 `Build Windows Installer`（仅生成构建 Artifact，不发布 Release）。

---

## 技术栈

- **桌面壳**：Electron 35 + electron-builder 26
- **后端服务**：Node.js 22 (`node:sqlite`) + Fastify 5 + Cheerio + Chokidar + Undici
- **前端界面**：React 19 + TypeScript 5.8 + Vite 6 + Motion + Lucide React
- **测试工具**：Vitest 3

---

## 说明与许可

- 本项目仅用于管理用户**本地已有**的视频文件元数据与播放体验，不提供、不存储、不分发任何视频或版权内容。
- 在线刮削功能仅在用户主动触发时访问对应公开网页，请遵守目标站点规则并控制请求频率。
- 本项目基于 [MIT License](package.json) 开源。
