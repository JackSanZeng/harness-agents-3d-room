# AI 之家

我家的三维户型，加上客厅两台电脑和书房这台 HP 上的 AI 机器人工作现场。

模型由 Blender 脚本参数化生成，同一条流水线出两样东西，用来对比效果：

- **视频**（路线一）：Blender 直接渲染成 MP4，只能看，不能交互
- **网页**（路线二）：导出 glb 模型，Three.js 实时播放，能旋转、点击、派任务

网页这一版接上了一个**本机控制服务**，所以它不只是一个展示：点电脑、点机器人、点大屏都能真的做事。

## 怎么用

双击项目里的 **`start-control.cmd`**。它会先构建网页（第一次会装依赖），然后启动控制服务并自动打开浏览器。
关掉那个黑色命令行窗口，控制服务就停了。

打开的网址里带一串令牌（`?k=...`），浏览器会记住它。**这个网址不要发给别人**：它能让人通过这个网页在这台电脑上打开 AI 的应用、执行任务。

网页地址：`http://127.0.0.1:8787/`

### 能做什么

| 点哪里 | 会发生什么 |
|---|---|
| 电脑（桌子、电脑本体） | 打开那台电脑的面板，列出上面的 AI、状态，以及「打开界面」按钮 |
| AI 机器人 | 打开它的操作面板：可以打开它自己的界面，也可以直接给它派任务 |
| 总览大屏 | 打开任务看板：新建、改派、改优先级、排序、删除、执行、停止 |

顶部栏：左边三个视角按钮（总览 / 客厅工位 / 书房），其余房间收在「房间」下拉框里；
右边三个图标按钮依次是任务看板、剖切/完整房屋（朝镜头的墙自动变透明）、标签开关。

### 三台电脑

| 电脑 | 位置 | 能操作吗 |
|---|---|---|
| Mac mini | 客厅 | 不能。远程通道还没接，网页里只能看 |
| ThinkBook | 客厅 | 不能，同上 |
| HP 办公电脑 | 书房 | 能。它就是运行这个网页的电脑 |

### HP 上这 8 个 AI 各自能做什么

| AI | 打开界面 | 派任务（不带界面执行） |
|---|---|---|
| Codex | `codex app` 打开桌面应用 | `codex exec` |
| ZCode | 用 `zcode://` 唤起 | 没有命令行入口，只能打开界面 |
| Antigravity | 用 `antigravity://` 唤起 | 同上 |
| OpenClaw | `openclaw dashboard` 打开控制台 | `openclaw agent` |
| Hermes | 新开一个终端窗口 | `hermes -z` |
| Pi CLI | 新开一个终端窗口 | `pi --print` |
| Claude Code | — | 按你的说明，Claude 现在用不了，网页里标为「不可用」 |

派任务时默认**只读**：AI 可以读文件、搜索、看代码，但不能改。要让它能改文件，勾上「允许改文件」。
工作目录留空的话，每个 AI 会在 `用户目录\AI任务\` 下有自己的一间。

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
tools/glb_info.py        查看导出的 glb 里有什么
ENVIRONMENT.md           这台电脑的环境备忘（路径陷阱、已知问题）
```

运行时数据在 `server/data/`（令牌、任务记录），已列入 `.gitignore`，不进仓库。

## 重新生成

在本目录打开命令行：

```bat
set PATH=D:\program files\nodejs;%PATH%

:: 1. 重建模型：两个 .blend、两张预览图、三份网页模型
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --view all --save ai-house.blend --save-cut ai-house-cutaway.blend --glb-dir web/public/models

:: 2. 网页：构建
cd web && npm run build && cd ..

:: 3. 视频：渲染 288 帧，再合成
"D:\Programs\Blender\blender.exe" --gpu-backend opengl -b --factory-startup --python blender\build_house.py -- --video video
ffmpeg -framerate 24 -i video\frames\%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 video\ai-house-blender.mp4
```

`--gpu-backend opengl` 不能省：这台机器上 Blender 5.3 默认的 Vulkan 后端一渲染就崩溃。

只渲染几帧检查镜头：把第 3 步换成 `--video video --frames 1,144,288`。

## 改内容

| 想改什么 | 改哪里 |
|---|---|
| 户型尺寸、门窗位置、家具 | `blender/build_house.py` 顶部的「户型」一段和 `furniture()` |
| 哪些 AI、在哪台电脑上、主题色、能不能用 | `web/shared/agents.mjs`（Blender 脚本里的 `AGENTS` 要同步改名字和颜色） |
| 机器人的动作 | `blender/build_house.py` 里的 `bot_pose()` |
| 镜头运动 | `blender/build_house.py` 里的 `animate_camera()` |
| 某个 AI 怎么启动、怎么执行任务 | `server/adapters.mjs` |
| 网页上每个 AI 的任务说明 | `web/shared/agents.mjs` 里的 `demoTask` |

## 部署到网上

`web/dist/` 是纯静态文件，不需要后端，上传到任意静态空间即可（GitHub Pages、Vercel、阿里云 OSS、自己的服务器都行）。地址用相对路径，放在子目录下也能用。

**注意**：静态部署后就没有控制服务了，只能看不能操作。要保留操作能力，就得让控制服务跑在某台能被你访问到的机器上，并且**不要**把令牌放进公开的网址里。

## 目前是占位、等你确认的

- 户型是按文字描述估的尺寸，不是真实比例
- 书房里 HP 电脑摆在靠窗一侧、两排机器人面朝南（这样从镜头方向能看到脸）
- 客厅两台电脑和机器人是演示状态，会自己随机地工作、庆祝
- HP 上的 AI 状态跟着真实任务走：没有任务时是「空闲」
- 家里两台电脑的远程通道（ToDesk 那条路）还没接
- 视频还是旧版本渲染的（只有客厅那 8 个机器人），重渲需要约 6 分钟，建议内存宽裕时单独跑

## Git

本地仓库已建好（分支 `main`）。`.gitignore` 排除了：令牌和任务记录（`server/data/`）、
依赖和构建产物、Blender 备份、视频中间帧。**推到公开仓库前先删 `ENVIRONMENT.md`**——
里面有这台机器的电脑名和软件清单，没有密码但属于内网信息。
