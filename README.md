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
- **插件与模型存储目录**　桌面端打开「设置 → 存储与扫描」，可查看插件与配置、运行库、语音模型的占用。默认目录是 `<userData>/plugins`，单独保存在 `<userData>/plugins.location.json` 的路径设置不受片库目录切换影响。
- **迁移资源**　选择新建或空白的专用文件夹，点击「迁移并切换目录」。复制并校验完成后立即生效，再清理原位置的已迁移文件。下载、处理视频或运行库正在使用时请等待任务结束。取消或校验失败时沿用原目录。「恢复默认」会把资源迁回默认位置。
- **迁移范围**　包含插件安装记录、托管的 FFmpeg、Whisper 基础程序、CUDA / Vulkan 加速包和语音模型。原视频、已导出的文件、片库数据库、AI 密钥和外部关联程序保持原位。请使用始终可访问的本机目录。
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

桌面端的「系统设置」分为「主程序」和「插件设置」。可以按分类浏览，也可以搜索 PotPlayer、代理、Whisper 等关键词。普通设置的修改可以跨分类保留，完成后点「保存设置」。外观即时生效，AI 服务单独保存。

「插件设置」只显示已安装、已启用且兼容的插件。点击插件卡片上的设置图标，或在插件主页打开设置，可以直接进入对应分类。FFmpeg 视频工具可设置新任务的默认处理方式和保存位置，单次任务仍可覆盖。

官方目录提供 FFmpeg 视频工具、AI 字幕和 AI 翻译。视频预览、文件去重和资源管理仍在[规划中](https://github.com/kangjian-haha/jav-shelf-plugins/blob/main/ROADMAP.md)。

Windows x64 桌面端默认不安装插件。在「插件中心 → 发现插件」中安装官方插件，或点击「导入插件」选择本地 JSON 包。「我的插件」显示已安装的插件、来源和版本，支持单独启用、停用或卸载。详见 [插件规范](./docs/PLUGIN_SPEC.md)。

在「设置 → 播放与媒体 → FFmpeg 运行库」统一管理 FFmpeg 和 FFprobe。扫描、封面截帧、网页兼容播放、视频工具和 AI 字幕共用通过检测的同一对程序。AI 翻译和直接调用外部播放器无需配置此运行库。未就绪时可在插件页点击「前往配置」，完成后点「返回插件」继续处理原先选中的文件。

- **自动选择**　优先使用已启用的应用托管版本或已关联的程序。没有安装记录时检测系统 PATH。可以选择「下载并安装」「导入离线 ZIP」或「关联本机程序」。关联时选择 `ffmpeg.exe`，同目录应有 `ffprobe.exe`。
- **高级设置**　保留旧版自定义路径。允许为两个程序分别填写完整路径，只填一个时在同目录查找另一个。点击「验证并应用」后同时生效，验证失败保留原配置。「恢复自动选择」会清除自定义路径，重新检测原有运行库。

- 在影片详情的「播放文件」中选中要处理的版本，点击标题栏右侧的「插件」。核对菜单顶部的当前文件，选择「FFmpeg 视频工具」进入插件主页。没有可用插件时隐藏入口，所选文件离线时按钮置灰。确认参数后点击「加入队列」才会开始处理。
- 如需批量处理本地视频，在「我的插件」中点击「打开插件」，或在「任务队列」中点击「添加任务」。
- H.264 / H.265 转码默认保留原始分辨率和帧率。分辨率上限可选 4K UHD（3840×2160，竖屏自动交换宽高）、1080p、720p、480p，低分辨率视频不会被放大。固定帧率可选 15、23.976、24、25、29.97、30、48、50、59.94、60 或 120 fps，通过丢帧或重复帧转换。
- H.265 默认选用 MP4，使用 `hvc1` 标记、8 位 HEVC Main、AAC-LC 立体声（有音轨时）和快速起播。iPhone 播放能力取决于机型，较旧机型建议选 1080p、30 fps。仍可手动切换到 MKV。硬件编码需要匹配的显卡、驱动和编码器。
- 支持仅转封装、提取第一条音轨或第一条内嵌文字字幕。转码和转封装保留首条视频及可用的首条音轨。默认将每个结果保存到对应原视频所在目录，也可为整批任务另选目录。已存在的文件不会被覆盖。任务完成后可点「打开位置」。开启自动监听的片库目录会按原规则收录符合扫描条件的视频。
- 添加任务后自动切换到「任务队列」。队列逐个执行，支持取消。关闭窗口到托盘后任务继续，完全退出会停止任务并清除本次队列记录。
- 插件包存放在「插件与模型存储目录」的 `installed` 子目录下。卸载插件会移除包和入口，保留共用运行库、原片和导出结果。在「播放与媒体」中可单独移除托管程序或解除关联。解除关联不会删除用户的程序。

[插件目录快照](./electron/catalog-v1.json)和[运行库清单](./electron/plugins.json)分别维护。未打包的桌面端可与同级的 `jav-shelf-plugins` 仓库联调。安装版通过「检查更新」读取该仓库的公开目录，按 SHA-256 校验官方插件包及 [FFmpeg-Builds 发布的 ZIP](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases)。局域网浏览器不提供本机插件操作权限。

### AI 翻译

1. 在「设置 → AI 服务」选择 DeepSeek、OpenAI 兼容服务或本机 Ollama。填写 API 地址和密钥，测试连接获取模型，也可手动填写模型 ID。点击「保存 AI 服务」。翻译需要支持 Chat Completions 和 JSON 对象输出的模型，具体见 [DeepSeek JSON 输出](https://api-docs.deepseek.com/guides/json_mode/)和 [Ollama 兼容接口](https://docs.ollama.com/api/openai-compatibility)。
2. 安装「AI 翻译」后，在影片详情点击「翻译资料」，选择是否包含简介，确认发送后预览并编辑译文，再点击「保存译文」。可在「全部影片 → 批量操作」批量翻译，跳过已有译文。中文标题可搜索，在「设置 → 插件设置 → AI 翻译」中选择原文、中文优先或双语显示。
3. 已有 UTF-8 SRT 字幕可在「AI 翻译」主页直接选择，导出简体中文或双语 SRT。程序按编号写回译文，保留原时间轴，原始文件和既有译文不会因卸载插件而删除。

密钥通过 Electron [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密保存在当前 Windows 用户的桌面应用数据目录中。不会经局域网设置接口返回。请保护自己的系统账户，同一账户下的其他应用仍可能访问数据。在线翻译会将所选文本发送给指定服务商，可能产生费用。请勿在聊天、日志或代码仓库中粘贴密钥。

### 本地 AI 字幕

1. 安装并启用「AI 字幕」，配置共享 FFmpeg 和 FFprobe。在「设置 → 插件设置 → AI 字幕」或插件主页的「管理模型」中下载模型。停用或卸载后保留本地模型。如需释放空间，请在卸载前移除模型。首次下载包含 [whisper.cpp Windows x64](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3) 和 [Silero 人声检测](https://huggingface.co/ggml-org/whisper-vad)。[模型文件](https://huggingface.co/ggerganov/whisper.cpp)和程序按固定版本及 SHA-256 校验。
2. 点击「播放文件 → 插件 → AI 字幕」，选择计算设备、模型和原声语言。可以先试生成前 3 分钟，再查看任务耗时和实际识别设备。仅原文试生成且视频超过 3 分钟时，队列按样本耗时估算全片时长。
3. 原文字幕全程本地生成，无需 API Key。默认保存在视频旁，例如 `IPX-127-LTX.ja.srt`。自动识别语言时使用 `.original.srt`，试生成会额外加 `.preview`。可在外部播放器中手动选择，新版内置播放器按最长文件名匹配同番号的不同副本。
4. 同时安装「AI 翻译」并配置好服务后，可联动生成 `.zh-CN.srt` 或 `.bilingual.srt`。翻译只发送字幕文本，保留原文字幕。若翻译失败，可在「AI 翻译」中选择该原文重试。任务支持取消，遇到同名文件请另选目录。

#### Whisper 计算设备

在「设置 → 插件设置 → AI 字幕」保存默认设备，或在任务页单独选择。自动模式按 **CUDA → Vulkan → CPU** 的顺序选择已安装且检测可用的设备。GPU 运行库按需下载安装，共用已有模型和基础人声检测组件。移除加速运行库不会删除模型或字幕。

| 计算设备 | 适用环境 | Windows x64 运行程序 |
| --- | --- | --- |
| NVIDIA CUDA | 具有兼容驱动的 NVIDIA 显卡，首次启动可能较慢 | [whisper.cpp 1.8.3 官方 CUDA 12.4 构建](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3)，约 439 MiB |
| Vulkan | 支持 Vulkan 的显卡。安装模型后检测设备，优先使用独立显卡 | [Mark-Ohler 的社区构建](https://github.com/Mark-Ohler/whisper-vulkan-windows/releases/tag/whisper-vulkan-v1.9.5)，约 14.6 MiB，使用 [whisper.cpp 1.9.5 源码及公开构建流程](https://github.com/Mark-Ohler/whisper-vulkan-windows/blob/aad43b203c99c383cda6b6739934b3690737dd97/.github/workflows/build.yml) |
| CPU | 无需 GPU 加速包，首次下载模型时安装 | whisper.cpp 1.8.3 基础程序 |

所有包按固定大小和 SHA-256 校验。实际识别必须与所选后端一致，显存不足、驱动异常或未启用预期的 GPU 时会提示错误。人声检测可独立使用 CPU。显存达到 6 GiB 的 GPU 可先试 Large V3 Turbo，显存较小或无法读取时可先试 Q5 量化版。CPU 用户可先试 Small 或 Base。推荐只供试用，下载大小并非运行时内存需求。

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
