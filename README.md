# JAV Shelf

面向 Windows 的本地日系影片管理桌面应用：高颜值海报墙、严格只读原文件、多移动硬盘离线管理、内置联网刮削、PotPlayer 联动播放，以及手机局域网扫码直连观看。

## 核心特性

- **严格只读原文件**：绝不移动、绝不重命名你的原始视频文件；所有封面、剧照、元数据均保存在独立数据目录。
- **多移动硬盘管理**：自动记录 Windows 卷标与卷序列号（即使盘符变动也能自动重新关联）；硬盘拔掉后依然可离线浏览海报墙、搜索与打标签。
- **自动刮削引擎**：智能提取番号（支持 `SSIS-001`、`FC2-PPV-xxxxxx`、多段 `CD1/CD2`、中字 `-C`、4K 等），支持 HTTP/SOCKS5 代理、多数据源优先级、队列刮削、手动改番号重刮与 FFmpeg 自动截帧兜底，同时兼容读取已有 `.nfo`。
- **PC 端 PotPlayer 播放**：默认一键调用 PotPlayer（可自动检测路径，并支持切换 MPV / VLC / 系统默认程序）。
- **手机局域网观看**：内置 Fastify 局域网流媒体服务与二维码弹窗；手机同 Wi-Fi 扫码即开触屏版海报墙，支持 HTTP Range 拖拽播放、手机外部播放器（VLC / nPlayer / Infuse）一键唤起与可选 FFmpeg 实时转封装。
- **系统托盘后台驻留**：关闭窗口时最小化到 Windows 系统托盘，手机可随时连入观影。

## 快速开始（Windows 本地开发与打包）

需要安装 **Node.js 22+**（零 C++ 编译依赖，直接使用内置 `node:sqlite`）：

```bash
# 1. 安装依赖
npm install

# 2. 开发模式运行（启动本地服务 + 前端热更新）
npm run dev

# 3. 以 Windows 桌面应用启动（Electron）
npm run build
npx electron .

# 4. 打包 Windows 安装包 (.exe) 与绿色便携版
npm run dist:win
```

打包产物会生成在 `release/` 目录下：
- `JAV Shelf-1.0.0-x64-nsis.exe`（标准 Windows 安装包）
- `JAV Shelf-1.0.0-x64-portable.exe`（绿色免安装版）

也可以将仓库推送到 GitHub，通过自带的 `.github/workflows/build-windows.yml` 自动在 Windows Runner 上编译打包 `.exe`。

## 运行自动化测试

```bash
npm test
```
