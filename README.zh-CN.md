# AI 之家 · AI House

<p align="left">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache_2.0-blue.svg" alt="License: Apache 2.0" /></a>
  <img src="https://img.shields.io/badge/blender-5.3-orange.svg" alt="Blender 5.3" />
  <img src="https://img.shields.io/badge/three.js-r187-blue.svg" alt="Three.js" />
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node >= 18" />
</p>

[English](README.md) · 中文

## 实机演示

<p align="center"><img src="docs/demo.gif" width="820" alt="房子全景实况" /></p>
<p align="center"><i>房子全景实况——机器人各就各位干活，状态、名牌、大屏实时变化。</i></p>

<p align="center"><img src="docs/demo-dispatch.gif" width="820" alt="点击机器人派任务" /></p>
<p align="center"><i>点击某个机器人，直接给它派发一个真实任务。</i></p>

<p align="center"><img src="docs/demo-board.gif" width="820" alt="从任务看板派发" /></p>
<p align="center"><i>或者从任务看板派发——点下执行，对应的机器人立刻开始工作。</i></p>

## 项目介绍

**AI 之家**是一栋三维小房子，16 个 AI coding agent——Claude Code、Codex、ZCode、Antigravity、OpenClaw、Hermes、Pi CLI——在里面各就各位地干活。
一切都是程序化生成的：一个 Python 脚本在 Blender 里搭出房子、家具、机器人和它们的动作，导出 glTF 给 Three.js 网页，还能顺手渲染一段宣传片。一个小巧的 Node 服务把页面变成真正的控制台：点一下机器人，就能给它派一个真的编码任务。

业余玩具项目。English docs: [README.md](README.md)。

## 特性

- 🏠 **程序化房子** —— 户型、墙体、门窗、家具、三个工位，全部由 [`blender/build_house.py`](blender/build_house.py) 无头模式生成
- 🤖 **16 个机器人，三种状态** —— 待机 / 打字 / 庆祝，动作由一个姿态函数烘焙，导出 glTF 后在网页里逐个循环
- 🌐 **可交互查看器** —— 旋转缩放、房间飞行按钮、剖切模式（朝镜头的墙自动变透明）、CSS2D 名牌、画布贴图实时刷新的总览大屏
- 🖱️ **点击即指挥** —— 点桌子或机器人：打开它自己的界面，或派一个真实任务——无界面调用它的命令行（`claude -p`、`codex exec`、`pi --print`、`hermes -z`、`openclaw agent`），输出实时流回页面
- 📋 **任务看板** —— 新建 / 改派 / 排序 / 停止；默认只读沙箱，每个 agent 有自己的工作目录
- 🎬 **一条流水线，两种产物** —— 同一次构建既渲染 MP4 宣传片，也发布可交互网页

## 截图

| | |
|---|---|
| ![剖切视图](renders/02_cutaway_sw.png) | ![户型俯视](renders/01_plan_top.png) |
| 剖切视图（Blender 渲染） | 户型俯视 |
| ![工位近景](docs/shot-study.png) | ![完整房屋](docs/shot-full.png) |
| 机器人工位 | 完整房屋模式，朝镜头的墙自动变透明 |
| ![机器人面板](docs/shot-agent.png) | ![任务看板](docs/shot-tasks.png) |
| 机器人面板——打开界面或派任务 | 任务看板，输出实时显示 |

Blender 渲染的宣传片在 `video/ai-house-blender.mp4`（12 秒，1080p），8 帧拼图见 `video/contact-sheet.png`。

## 工作原理

```
build_house.py ──► house-full.glb / house-cut.glb / bots.glb（含动画）
      │                                   │
      ├──► 渲染图 / MP4 宣传片             ▼
      │                            Vite + Three.js 网页
      └──► .blend 工程文件              ▲ 状态经 SSE 推送
                                        │
                              Node 控制服务（仅监听 127.0.0.1）
                                        ├── 任务存储（JSON 文件）
                                        ├── 无界面拉起 agent 命令行
                                        └── 令牌鉴权
```

## 快速开始

> 在 Windows 11 + Blender 5.3 + Node 22 上开发测试。Vulkan 后端会崩的机器上，Blender 必须加 `--gpu-backend opengl` 运行。

```bat
git clone https://github.com/JackSanZeng/harness-agents-3d-room.git
cd harness-agents-3d-room
start-control.cmd
```

就这三步。脚本首次运行会装网页依赖、构建页面，然后启动控制服务并打开浏览器（`http://127.0.0.1:8787/`）。

依赖：

| 工具 | 用途 | 说明 |
|---|---|---|
| [Blender](https://www.blender.org/) ≥ 5.3 | 搭房子、渲染 | 只在重新生成素材时需要 |
| [Node.js](https://nodejs.org/) ≥ 18 | 网页构建 + 控制服务 | 必需 |
| AI 命令行（`claude` / `codex` / `pi` / `hermes` / `openclaw`） | 派发真实任务 | 可选——没装的话机器人自己表演 |

控制服务只监听 `127.0.0.1`，启动时会打印一个访问令牌（`?k=...`），所有接口调用都需要它。

## 配置

所有电脑和 agent 都在一个文件里：[`web/shared/agents.mjs`](web/shared/agents.mjs)，网页和控制服务共用。

```js
hp1: { name: 'Codex', machine: 'hp', color: '#10A37F',
       kind: 'app', open: 'codex', dispatch: 'codex' },
```

- `open` —— 怎么打开它自己的界面（`codex app`、`protocol:` 链接，或新开终端）
- `dispatch` —— [`server/adapters.mjs`](server/adapters.mjs) 里哪个适配器负责无界面执行（`null` = 只能打开界面）
- `off` —— 标记为暂不可用

加一台电脑或一个 agent，重建场景，就有新机器人入座。

## 重新生成素材

```bat
set PATH=D:\program files\nodejs;%PATH%

:: 1. 重建房子：.blend、渲染图和三份网页模型
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --view all --save ai-house.blend --save-cut ai-house-cutaway.blend --glb-dir web\public\models

:: 2. 构建网页
cd web && npm run build && cd ..

:: 3. 渲染 12 秒宣传片（288 帧）并合成
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --video video
ffmpeg -framerate 24 -i video\frames\%%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 video\ai-house-blender.mp4
```

## 路线图

- [ ] 远程机器——通过 ToDesk 的 MCP 通道驱动另外两台电脑
- [ ] 真实状态——直接读取 agent 的实时会话，替代模拟的待机/打字
- [ ] 更多房间——车库服务器机架、院子……
- [ ] 用现在 16 个机器人的场景重渲宣传片

## 参与

欢迎 issue 和 PR。大改动（新适配器、场景布局）请先开 issue 讨论。

## 许可

基于 [Apache License 2.0](LICENSE) 协议开源。
