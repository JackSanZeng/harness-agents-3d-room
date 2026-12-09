# AI House · AI 之家

<p align="center">
  <a href="#license"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/blender-5.3-orange.svg" alt="Blender 5.3" />
  <img src="https://img.shields.io/badge/three.js-r187-blue.svg" alt="Three.js" />
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node >= 18" />
</p>

<p align="center">
  <img src="docs/demo.gif" width="820" alt="AI House live demo" />
</p>

**AI House** is a tiny 3D house where 16 AI coding agents — Claude Code, Codex, ZCode, Antigravity, OpenClaw, Hermes, Pi CLI — sit at their desks, typing away.
Everything is procedural: one Python script builds the house, the furniture, the robots and their animations in Blender, exports glTF for a Three.js web viewer, and even renders a trailer. A small Node.js service turns the page into a real control panel: click a robot and dispatch an actual coding task.

一个业余玩具项目：把 16 个 AI coding agent 塞进一栋三维小房子里。Blender 参数化建模，Three.js 实时渲染，Node 控制服务负责把任务真正派下去。

[English](#features) · [中文](#中文说明)

## Features

- 🏠 **Procedural house** — floor plan, walls, doors, windows, furniture and three workstations, all generated headlessly by [`blender/build_house.py`](blender/build_house.py)
- 🤖 **16 robots, 3 moods** — idle / typing / celebrate animations baked from a single pose function, exported as glTF and looped per-agent on the web
- 🌐 **Interactive viewer** — orbit / zoom, room fly-to buttons, cutaway mode where walls facing the camera fade out, CSS2D name tags, live dashboard drawn on a canvas texture
- 🖱️ **Click to command** — click a desk or a robot: open the agent's own UI, or dispatch a real task that runs its CLI headlessly (`claude -p`, `codex exec`, `pi --print`, `hermes -z`, `openclaw agent`) with streaming output back into the page
- 📋 **Task board** — create / reassign / reorder / stop tasks, per-agent read-only-by-default sandbox and working directory
- 🎬 **One pipeline, two outputs** — the same build renders an MP4 trailer and publishes the interactive page

## Screenshots

![Dispatch demo](docs/demo-dispatch.gif)

*Clicking a robot to dispatch a real task · 点击机器人，直接派发任务*

| | |
|---|---|
| ![Cutaway](renders/02_cutaway_sw.png) | ![Floor plan](renders/01_plan_top.png) |
| Cutaway (Blender render) | Floor plan |
| ![Workstations](docs/shot-study.png) | ![Full house](docs/shot-full.png) |
| Agent workstations | Full house mode — walls facing the camera fade away |
| ![Agent panel](docs/shot-agent.png) | ![Task board](docs/shot-tasks.png) |
| Agent panel — open UI or dispatch | Task board with live output |

The Blender-rendered trailer lives at `video/ai-house-blender.mp4` (12s, 1080p), with a contact sheet at `video/contact-sheet.png`.

## How it works

```
build_house.py ──► house-full.glb / house-cut.glb / bots.glb (+ animations)
      │                                   │
      ├──► renders /  MP4 trailer         ▼
      │                            Vite + Three.js web app
      └──► .blend files               ▲ state via SSE
                                      │
                            Node control server (127.0.0.1)
                                      ├── task store (JSON file)
                                      ├── spawn agent CLI headlessly
                                      └── token auth
```

## Quick Start

> Tested on Windows 11 + Blender 5.3 + Node 22. Blender must run with `--gpu-backend opengl` on machines where the Vulkan backend crashes.

```bat
git clone https://github.com/JackSanZeng/harness-agents-3d-room.git
cd harness-agents-3d-room
start-control.cmd
```

That's it. The script installs web dependencies on first run, builds the page, starts the control server and opens your browser at `http://127.0.0.1:8787/`.

Requirements:

| Tool | Used for | Notes |
|---|---|---|
| [Blender](https://www.blender.org/) ≥ 5.3 | building the house, rendering | only needed to regenerate assets |
| [Node.js](https://nodejs.org/) ≥ 18 | web build + control server | required |
| AI CLIs (`claude` / `codex` / `pi` / `hermes` / `openclaw`) | dispatching real tasks | optional — without them the robots just demo |

The server binds to `127.0.0.1` only and prints an access token at startup (`?k=...`); every API call requires it.

## Configuration

All agents and machines live in one file: [`web/shared/agents.mjs`](web/shared/agents.mjs), shared by the web app and the server.

```js
hp1: { name: 'Codex', machine: 'hp', color: '#10A37F',
       kind: 'app', open: 'codex', dispatch: 'codex' },
```

- `open` — how to bring up the agent's own UI (`codex app`, a `protocol:` URL, or a new terminal)
- `dispatch` — which adapter in [`server/adapters.mjs`](server/adapters.mjs) runs tasks headlessly (`null` = UI only)
- `off` — mark an agent as unavailable

Add a machine or an agent, rebuild the scene, and a new robot takes its seat.

## Regenerating assets

```bat
set PATH=D:\program files\nodejs;%PATH%

:: 1. rebuild the house: .blend files, renders and the three web models
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --view all --save ai-house.blend --save-cut ai-house-cutaway.blend --glb-dir web\public\models

:: 2. rebuild the web app
cd web && npm run build && cd ..

:: 3. render the 12s trailer (288 frames) and encode it
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --video video
ffmpeg -framerate 24 -i video\frames\%%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 video\ai-house-blender.mp4
```

## Roadmap

- [ ] Remote machines — drive the two off-site computers through ToDesk's MCP bridge
- [ ] Real agent status — read live sessions instead of simulated idle/typing
- [ ] More rooms — garage server rack, garden…
- [ ] Re-render the trailer with the current 16-robot scene

## Contributing

Issues and PRs welcome. For big changes (new adapters, scene layout) please open an issue first.

## License

[MIT](LICENSE) © 2026 JackSanZeng

---

## 中文说明

一栋三维小房子，16 个 AI coding agent 在里面各就各位地干活。业余玩具项目，Blender 参数化建模 + Three.js + 一个小 Node 服务。

**快速开始**：装好 [Blender ≥ 5.3](https://www.blender.org/) 和 [Node ≥ 18](https://nodejs.org/)，然后：

```bat
start-control.cmd
```

首次运行会装依赖、构建网页，然后启动控制服务并打开浏览器。点机器人可以打开它的界面，或直接给它派任务——任务由本机控制服务以无界面方式真实执行（默认只读沙箱），输出实时流回页面。

**交互**：点电脑看它上面的 AI；点机器人进操作面板；点大屏进任务看板（新建 / 改派 / 优先级 / 停止）。顶部按钮切换视角、剖切视图和标签。

**改配置**：[`web/shared/agents.mjs`](web/shared/agents.mjs) 一份清单管所有电脑和 agent；每个 agent 怎么启动、怎么无界面执行写在 [`server/adapters.mjs`](server/adapters.mjs)。改动后重新构建即可。

**重新生成场景**：见上文 *Regenerating assets*，一条脚本出 `.blend`、渲染图、glb 和 MP4。

**已知限制**：另外两台电脑目前是演示模式（机器人随机表演）；渲染的视频还是旧场景；GIF 演示约 8MB，首次加载稍慢。
