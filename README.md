# AI 之家（Agents House）

一栋三维小房子，16 个 AI coding agent（Claude Code、Codex、ZCode、Antigravity、OpenClaw、Hermes、Pi CLI……）在里面各就各位地干活。
户型、家具、角色均为演示虚构，与任何真实住宅无关。

![总览](docs/shot-overview.png)

同一套 Blender 脚本产出两条线，用来对比效果：

- **视频**（路线一）：Blender 直接渲染 MP4，只能看，不能交互
- **网页**（路线二）：导出 glb，Three.js 实时播放，能旋转、点击、派任务——接上本机控制服务后，点机器人是真的能把任务派出去的

## 效果预览

| | |
|---|---|
| ![剖切视图](renders/02_cutaway_sw.png) | ![户型俯视](renders/01_plan_top.png) |
| 剖切视图（Blender 渲染） | 户型俯视 |
| ![工位近景](docs/shot-study.png) | ![完整房屋](docs/shot-full.png) |
| 工位近景（网页） | 完整房屋模式，朝镜头的墙自动变透明 |
| ![机器人面板](docs/shot-agent.png) | ![任务看板](docs/shot-tasks.png) |
| 点机器人：打开界面 / 派任务 | 任务看板：改派、优先级、实时输出 |

视频在 `video/ai-house-blender.mp4`（12 秒，1080p），8 帧拼图见 `video/contact-sheet.png`。

## 怎么用

双击 **`start-control.cmd`**：装依赖（首次）→ 构建网页 → 启动控制服务 → 自动打开浏览器。
关掉那个黑色命令行窗口，服务就停了。

网址里带一串令牌（`?k=...`），浏览器会记住它。**这个网址不要发给别人**：它等于“允许通过这个网页在这台电脑上打开 AI 应用、执行任务”。

网页地址：`http://127.0.0.1:8787/`

### 交互入口

| 点哪里 | 会发生什么 |
|---|---|
| 电脑（桌子、电脑本体） | 打开这台电脑的面板：上面的 AI、状态、「打开界面」按钮 |
| AI 机器人 | 打开操作面板：打开它自己的界面，或直接派任务 |
| 总览大屏 | 任务看板：新建、改派、优先级、排序、删除、执行、停止 |

顶部栏：三个常用视角按钮，其余房间收在「房间」下拉框；右边三个图标按钮是任务看板、剖切/完整房屋、标签开关。

### 场景里的三台电脑

| 电脑 | 能操作吗 |
|---|---|
| 两台演示机 | 不能。远程通道还没接，机器人自己随机表演 |
| 本机那台 | 能。它就是运行这个网页的电脑，8 个 agent 都可以真的派任务 |

### 本机 8 个 AI（默认配置，可在 `web/shared/agents.mjs` 里改）

| AI | 打开界面 | 派任务（无界面执行） |
|---|---|---|
| Codex | `codex app` | `codex exec` |
| ZCode | `zcode://` 唤起 | 无命令行入口，只能打开界面 |
| Antigravity | `antigravity://` 唤起 | 同上 |
| OpenClaw | `openclaw dashboard` | `openclaw agent` |
| Hermes | 新开终端窗口 | `hermes -z` |
| Pi CLI | 新开终端窗口 | `pi --print` |
| Claude Code / Claude CLI | — | 默认标为「不可用」，想启用删掉配置里的 `off` 字段 |

派任务默认**只读**；勾上「允许改文件」它才能写。工作目录留空时，每个 AI 在 `用户目录\AI任务\` 下有自己的一间。

## 目录

```
start-control.cmd        一键启动：装依赖、构建网页、起服务、开浏览器
blender/build_house.py   生成脚本：户型、家具、机器人、动作、导出、渲染
blender/preview_bots.py  只渲机器人近景，检查形象用
server/server.mjs        控制服务：任务存储、派发、打开 AI 界面
server/adapters.mjs      每个 AI 怎么启动、怎么执行任务
server/selftest.mjs      自检：确认各 AI 的启动器都能解析（--launch 再测开终端）
server/apitest.ps1       接口测试：访问限制、派一个真实任务
web/shared/agents.mjs    电脑和 AI 的清单（网页和服务共用这一份）
web/src/main.js          三维场景、镜头、标签、拾取
web/src/panels.js        右侧面板：总览 / 电脑 / AI 操作 / 任务看板
web/src/api.js           和控制服务通信
docs/                    README 用的截图
tools/glb_info.py        查看导出的 glb 里有什么
ENVIRONMENT.md           开发机的环境备忘（路径陷阱、已知问题）
```

运行时数据在 `server/data/`（令牌、任务记录），已列入 `.gitignore`，不进仓库。

## 重新生成

在本目录打开命令行：

```bat
set PATH=D:\program files\nodejs;%PATH%

:: 1. 重建模型：两个 .blend、两张渲染图、三份网页模型
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --view all --save ai-house.blend --save-cut ai-house-cutaway.blend --glb-dir web/public/models

:: 2. 网页：构建
cd web && npm run build && cd ..

:: 3. 视频：渲染 288 帧，再合成
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --video video
ffmpeg -framerate 24 -i video\frames\%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 video\ai-house-blender.mp4
```

`--gpu-backend opengl` 不能省：Blender 5.3 默认的 Vulkan 后端在部分机器上一渲染就崩。
只渲几帧检查镜头：把第 3 步换成 `--video video --frames 1,144,288`。

## 改内容

| 想改什么 | 改哪里 |
|---|---|
| 户型尺寸、门窗位置、家具 | `blender/build_house.py` 顶部的「户型」一段和 `furniture()` |
| 哪些 AI、在哪台电脑上、主题色、能不能用 | `web/shared/agents.mjs`（Blender 脚本里的 `AGENTS` 同步改名字和颜色） |
| 机器人的动作 | `blender/build_house.py` 里的 `bot_pose()` |
| 镜头运动 | `blender/build_house.py` 里的 `animate_camera()` |
| 某个 AI 怎么启动、怎么执行任务 | `server/adapters.mjs` |

## 部署到网上

`web/dist/` 是纯静态文件，上传到任意静态空间即可（GitHub Pages、Vercel、OSS、自己的服务器）。
静态部署后没有控制服务，只能看不能操作；要保留操作能力，让控制服务跑在你能访问到的机器上，**别把令牌放进公开网址**。

## Git

本地仓库分支 `main`。`.gitignore` 排除了令牌和任务记录（`server/data/`）、依赖和构建产物、视频中间帧。
**推到公开仓库前先删 `ENVIRONMENT.md`**——它是开发机的环境备忘，没有密码但属于内网信息。

## 已知限制

- 场景布局是演示用的虚构户型，不是真实比例
- 两台演示机上的机器人是随机表演；本机 AI 的状态跟着真实任务走
- 视频还是早期版本渲染的（工位机器人数量比现在少），重渲约 6 分钟，建议内存宽裕时单独跑
