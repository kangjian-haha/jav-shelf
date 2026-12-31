<p align="center">
  <img src="build/icon.png" alt="JAV Shelf" width="88" height="88" />
</p>

<h1 align="center">JAV Shelf</h1>

<p align="center">
  把分散在电脑和移动硬盘上的影片整理成一个本地片库。<br/>
  硬盘离线时也能查资料，接回硬盘后可以选择版本播放、转码或生成字幕。
</p>

<p align="center">
  <a href="https://github.com/kangjian-haha/jav-shelf/releases"><img src="https://img.shields.io/github/v/release/kangjian-haha/jav-shelf?style=flat-square&amp;label=Release" alt="GitHub Release" /></a>
  <a href="https://github.com/kangjian-haha/jav-shelf/actions/workflows/build-windows.yml"><img src="https://img.shields.io/github/actions/workflow/status/kangjian-haha/jav-shelf/build-windows.yml?style=flat-square&amp;label=Windows%20Build" alt="Windows 构建" /></a>
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT" />
</p>

<p align="center">
  <a href="https://github.com/kangjian-haha/jav-shelf/releases"><b>下载 Windows 版</b></a> ·
  <a href="#安装与使用">快速入门</a> ·
  <a href="#插件中心">插件清单</a> ·
  <a href="#存储与迁移">存储与迁移</a> ·
  <a href="#本地开发与打包">本地开发</a>
</p>

JAV Shelf 可以按番号识别影片、补全封面和资料、管理演员与收藏，并通过桌面播放器或局域网浏览器播放本地视频。**扫描只读取原文件**，不移动或重命名视频和字幕。转码、提取音轨和生成字幕会在你确认后创建新文件。

本文介绍 `main` 分支的功能。使用已发布的安装包时，请同时查看对应版本的 [发行说明](https://github.com/kangjian-haha/jav-shelf/releases)。

## 安装与使用

### 平台支持说明

项目提供 Windows x64 构建。安装包自带桌面运行环境，浏览片库和调用本地播放器无需安装 Node.js、FFmpeg 或 AI 模型。macOS 和 Linux 暂无官方安装包，本文的桌面插件和运行库说明针对 Windows x64。

| 在 Releases 中选择 | 适用场景 |
| --- | --- |
| `JAV-Shelf-<version>-x64-setup.exe` | 常规安装，可选择安装目录并创建快捷方式 |
| `JAV-Shelf-<version>-x64-portable.exe` | 免安装运行，可使用程序同级的 `JAV-Shelf-Data` 存放片库数据 |

### 建立第一个片库

1. **选择目录。** 在「硬盘管理」点击「选择目录」，选中视频所在文件夹，填写便于辨认的硬盘别名。可以添加多个目录。
2. **确定资料来源。** 如果已有 `.nfo` 和封面，可勾选优先导入。默认会自动联网刮削需要补全资料的新影片。如想先离线整理，请在扫描前到「设置 → 存储与扫描」关闭「扫描发现新影片后自动开始刮削」，并保存设置。
3. **添加并扫描。** 点击「添加并扫描」，在「全部影片」查看结果。勾选自动监听后，软件会收录目录中新出现的影片。也可对单个目录点「立即扫描」，或点「扫描全部在线硬盘」。
4. **选择文件播放。** 打开影片详情，在「播放文件」中选中所需版本。播放、打开文件位置和插件处理使用同一个选择。

> 扫描默认跳过小于 5 MiB 的视频。新增文件没有出现时，请先检查文件大小、目录是否在线以及筛选条件。

### 同一番号有多个文件

假设两个目录中分别有以下文件。

```text
E:\收藏\SSNI-497-C.mp4
F:\修复版\www.98T.la@SSNI-497_restored.mp4
```

识别为同一番号后，「全部影片」显示一张 `SSNI-497` 卡片。详情页分别列出文件名、目录、大小和在线状态，每个文件保留自己的续播进度。可以切换版本，无需改名或合并原视频。

硬盘拔出后仍可搜索片库、查看封面和编辑资料。接回硬盘后可点「检测插拔」。Windows 下软件会尝试根据卷信息重新关联变化的盘符。如果你已经手动把文件搬到新目录，可在「硬盘管理」使用「迁移目录」核对相对路径并更新索引。

## 核心特性

| 想做什么 | 从哪里开始 |
| --- | --- |
| 挑选影片 | 「首页」提供随机放映室、最近收藏的演员和最近入库影片。「全部影片」可按番号、片名、演员、年份、标签、硬盘及观看状态等筛选。 |
| 管理演员和分类 | 在「演员墙」收藏演员、查看出演作品、合并重复档案或同步 Gfriends 头像。可按片商浏览，在「分类管理」整理分类。 |
| 补全资料 | 在「设置 → 刮削与数据源」配置 JavBus、JavDB 或自定义 JSON 数据源，调整顺序、请求间隔及 HTTP / SOCKS5 代理。到「刮削队列」查看进度或单独试爬。 |
| 修正识别结果 | 在影片详情点击「编辑资料」修改番号、标题、演员、封面及版本角标。可锁定手工资料，避免自动批量刮削覆盖。 |
| 查找重复收藏 | 「硬盘管理 → 重复影片核查」按番号和分段归组，方便对照不同目录的副本。内容完全相同与否仍需核实。 |
| 查看统计 | 「数据概览」展示影片数量、容量和分布。 |
| 从浏览器联动 | 在「设置 → 浏览器联动」生成适用于 Tampermonkey / Violentmonkey 的脚本。在支持的网站查看入库标记、隐藏已入库条目、打开本地文件位置或剪藏页面资料。 |
| 调整界面 | 在「设置 → 外观与布局」切换 6 种背景、8 种强调色或自定义颜色。设置页支持搜索分类、关键词和已启用的插件。 |

### 桌面和手机播放

- **桌面端**在「设置 → 播放与媒体」选择 PotPlayer、MPV、VLC 或系统默认程序。可自动检测常见播放器路径。也可以在详情页选择「网页内预览」。
- **网页播放器**支持断点续播、倍速和同目录的 `.srt`、`.vtt`、`.ass`、`.ssa` 外挂字幕。长按右方向键可临时以 2 倍速播放。
- **手机端**与电脑接入同一局域网后，点击「手机扫码观看」。浏览器无法直接播放时，可尝试手机端 VLC、nPlayer、Infuse 或 FFmpeg 兼容播放。影片所在硬盘和电脑都要保持在线。

局域网服务默认开启，默认端口为 `9821`。请仅在可信网络中使用。可在「设置 → 局域网」关闭访问或修改端口，保存后重启软件。关闭桌面窗口会保留托盘服务，完全退出后手机无法继续连接。

## 插件中心

**已有 3 个官方插件，另有 3 个插件处于规划阶段。** 桌面端默认不预装插件。打开「插件中心 → 发现插件」，按需安装。已有本地 JSON 插件包时也可以选择「导入插件」。

| 已提供 | 适合的任务 | 需要准备 |
| --- | --- | --- |
| [FFmpeg 视频工具](https://github.com/kangjian-haha/jav-shelf-plugins#ffmpeg-视频工具) | 转码、压缩、转换封装格式、提取音频或已有的内嵌文字字幕 | FFmpeg 和 FFprobe |
| [AI 字幕](https://github.com/kangjian-haha/jav-shelf-plugins#ai-字幕) | 识别视频对白，生成带时间轴的原文 SRT | FFmpeg 和 FFprobe、一个本地 Whisper 模型。只生成原文无需 API Key |
| [AI 翻译](https://github.com/kangjian-haha/jav-shelf-plugins#ai-翻译) | 翻译标题、简介或已有的 UTF-8 SRT，输出简体中文或双语字幕 | 已配置的翻译服务和模型。可独立使用，无需 FFmpeg |

### 规划中，尚未实现

以下插件目前无法安装，尚未确定发布时间。详细设想见[插件路线图](https://github.com/kangjian-haha/jav-shelf-plugins/blob/main/ROADMAP.md)。

| 插件 | 计划提供的功能 | 当前可以做什么 |
| --- | --- | --- |
| 视频预览 | 从指定版本的多个时间点截图，生成拼图或短预览片段 | 网页内播放视频，缺少封面时可自动截帧 |
| 文件去重 | 跨目录比较文件内容，列出完全相同的副本、位置和可释放空间 | 按番号和分段核查重复收藏 |
| 资源管理 | 按番号、演员或年份预览目录与命名规则，提示重名冲突，导出整理后的副本 | 浏览目录、更新已搬迁文件的索引位置 |

### 选择插件和输入文件

- 处理片库里的视频时，在详情页选中版本，点击「播放文件 → 插件」。菜单顶部会显示当前文件。没有可用动作时隐藏入口，选中的文件离线时入口置灰。
- 处理片库外的文件时，在「我的插件」中打开对应工具，也可从「任务队列 → 添加任务」进入。确认参数后再提交。
- 在「我的插件」更新、停用或卸载。停用后保留安装记录，卸载后移除插件包和入口。已有译文、导出文件、共享运行库和语音模型会保留。若要释放模型空间，请在卸载 AI 字幕前移除模型。
- 「设置 → 插件设置」只列出已启用且兼容的插件。可以从插件卡片的设置图标直接进入。桌面插件管理和任务提交仅在桌面客户端提供。

### FFmpeg 运行库

在「设置 → 播放与媒体 → FFmpeg 运行库」一次配置 `ffmpeg.exe` 和 `ffprobe.exe`。扫描、封面截帧、网页兼容播放、视频工具和 AI 字幕共用这对程序。**单独使用 AI 字幕无需再安装 FFmpeg 视频工具插件。**

可选「下载并安装」「导入离线 ZIP」或「关联本机程序」。关联时选择 `ffmpeg.exe`，同目录需有 `ffprobe.exe`。两个程序分开放置时，在「高级设置」分别填入完整路径并点击「验证并应用」。自定义路径优先，恢复自动选择后使用原有的托管或关联程序。没有安装记录时会检测系统 PATH。

### 从视频生成中文字幕

1. 在「发现插件」安装 **AI 字幕** 和 **AI 翻译**，并先配置好 FFmpeg 运行库。在「设置 → AI 服务」配置 DeepSeek、OpenAI 兼容服务或本机 Ollama，选择支持 JSON 输出的模型，点击「保存 AI 服务」。
2. 在「设置 → 插件设置 → AI 字幕」下载 Whisper 模型。CPU 可直接使用基础程序，CUDA 和 Vulkan 运行库可选。建议先用「试生成 3 分钟」检查效果和速度。
3. 从影片详情选择具体版本，打开 AI 字幕，选择原声语言和字幕输出，确认后加入队列。默认在视频旁生成字幕，原文始终保留。
4. 例如选择 `IPX-127-LTX.mp4`、日语和简体中文输出，会得到 `IPX-127-LTX.ja.srt` 与 `IPX-127-LTX.zh-CN.srt`。外部播放器未自动加载时，可手动选择对应的 SRT。

已有原文字幕时，直接在「AI 翻译」中选择 SRT 即可。翻译影片资料时，在详情页点「翻译资料」，预览、编辑后保存。也可在「全部影片 → 批量操作」批量翻译，跳过已有译文的影片。原文和译文分开保存，支持中文标题搜索。

更多转码参数、硬件选择、字幕文件名及插件开发方法见 [JAV Shelf 插件仓库](https://github.com/kangjian-haha/jav-shelf-plugins)。

## 存储与迁移

「设置 → 存储与扫描」分别管理两类数据。下表中的 `<userData>` 指 Electron 桌面端的用户数据目录。可用页面上的「打开当前目录」或「打开目录」查看实际位置。

| 数据 | 默认位置 | 切换行为 |
| --- | --- | --- |
| 片库数据库、封面、剧照和头像 | `<userData>/library-data` | 可勾选迁移现有数据。应用后桌面端重启，路径记录在 `bootstrap.json` |
| 插件、托管运行库、语音模型和 GPU 加速包 | `<userData>/plugins` | 选择新建或空白的专用目录，点击「迁移并切换目录」。复制、校验后切换并清理旧副本，立即生效。路径记录在 `plugins.location.json` |

迁移前请等下载和处理任务结束。插件资源迁移可取消，也可恢复默认目录。影片、已导出的文件、AI 服务密钥和手动关联的外部程序留在原位置。便携版在未指定自定义片库目录时会优先使用程序旁已有的 `JAV-Shelf-Data`。

### 文件和隐私

- 联网刮削会向所选数据源请求资料。请遵守数据源的访问规则。未找到资料时，可在「刮削队列 → 在线番号试爬」输入番号或 JavDB 详情链接排查。
- 本地语音识别无需上传音视频。使用在线翻译时，确认后会将所选文本发送给服务商，可能产生费用。API Key 在本机通过 Electron [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密保存。请勿把密钥、登录 Cookie 或个人片库路径贴到公开 Issue。
- 导出文件默认放在源文件旁，也可另选目录。遇到同名文件会停止并提示。若不希望转码副本被自动收录，请输出到监听范围之外。

## 本地开发与打包

使用支持 `node:sqlite` 的 Node.js 22 维护版本或 Node.js 24，以及 npm。从准备存放项目的目录开始，进入仓库根目录后安装依赖并启动桌面端。

```powershell
git clone https://github.com/kangjian-haha/jav-shelf.git
cd jav-shelf
npm ci
npm run dev:electron
```

仅开发网页和后端时，可单独运行 `npm run dev`。Vite 默认使用 `5173`，将 API 和媒体请求代理至 `127.0.0.1:9821`。调试插件安装、运行库、字幕或密钥管理时请使用 Electron。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 检查前端、服务端和 Electron 的 TypeScript 类型 |
| `npm test` | 运行 Vitest 测试 |
| `npm run build` | 构建网页、服务端和桌面主进程 |
| `npm run start:server` | 构建后单独启动 Fastify 服务 |
| `npm run dist:win` | 将 Windows x64 安装包和便携版输出到 `release/` |

[Windows 构建工作流](./.github/workflows/build-windows.yml)支持手动生成构建产物。推送匹配 `v*` 的标签会触发构建并发布 GitHub Release。

### 项目结构

| 目录 | 主要内容 |
| --- | --- |
| [electron](./electron) | 桌面窗口、托盘、插件注册与安装、AI 服务、模型和任务执行 |
| [server](./server) | Fastify API、SQLite、扫描、刮削、外部播放器和媒体串流 |
| [web/src](./web/src) | React 界面、组件、主题和样式 |
| [shared](./shared) | 主进程和前端共用的接口类型 |
| [tests](./tests) | 片库、播放、插件和 AI 功能测试 |

开发插件请阅读[插件规范](./docs/PLUGIN_SPEC.md)和[插件仓库的联调说明](https://github.com/kangjian-haha/jav-shelf-plugins#本地联调)。[FFmpeg 插件改造说明](./docs/FFMPEG_PLUGIN_MIGRATION.md)记录了旧版运行库的迁移规则。

## 说明与许可

JAV Shelf 管理用户已有的本地影片，不提供影片下载或分发服务。主程序采用 [MIT 许可](./package.json)。外部播放器、运行库和模型各自适用其发布者的许可。
