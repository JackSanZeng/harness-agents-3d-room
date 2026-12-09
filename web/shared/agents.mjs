// 网页和控制服务共用的清单：有哪些电脑、哪些 AI、各自能做什么。
// key 要和 Blender 脚本 build_house.py 里的 AGENTS 对应，改这里时两边一起改。
// name/place/note 各带 En 字段：英文界面用 En，中文界面用默认。

export const MACHINES = {
  mac: { name: 'Mac mini', place: '客厅', placeEn: 'Living room', local: false, note: '配置较低', noteEn: 'low-spec' },
  think: { name: 'ThinkBook', place: '客厅', placeEn: 'Living room', local: false, note: '', noteEn: '' },
  hp: { name: '台式电脑', nameEn: 'Desktop PC', place: '书房', placeEn: 'Study', local: true, note: '就是现在运行这个网页的电脑', noteEn: 'the machine serving this page' },
};

// kind：app 桌面应用 / cli 命令行
// open：怎么打开它的界面。protocol:xxx 用链接唤起桌面应用；terminal:xxx 开一个运行它的终端；其余见 server/adapters.mjs
// dispatch：不带界面执行任务时用哪套调用方式（写在 server/adapters.mjs 里）。没有就写 null
// off：true 表示这个 AI 现在用不了，网页上不再给它「打开界面」「派任务」的按钮
export const AGENTS = {
  mac1: { name: 'Hermes', machine: 'mac', color: '#F28C28', kind: 'cli', open: null, dispatch: null, demoTask: '整理今日待办和日程' },
  mac2: { name: 'OpenClaw', machine: 'mac', color: '#F4C430', kind: 'cli', open: null, dispatch: null, demoTask: '值守消息渠道' },
  mac3: { name: 'Claude Code', machine: 'mac', color: '#D97757', kind: 'app', open: null, dispatch: null, demoTask: '重构命令行工具的一个模块' },
  tb1: { name: 'Codex', machine: 'think', color: '#10A37F', kind: 'app', open: null, dispatch: null, demoTask: '修复失败的单元测试' },
  tb2: { name: 'Claude Code', machine: 'think', color: '#D97757', kind: 'app', open: null, dispatch: null, demoTask: '补写接口文档' },
  tb3: { name: 'ZCode', machine: 'think', color: '#2F6BFF', kind: 'app', open: null, dispatch: null, demoTask: '搭这套三维户型' },
  tb4: { name: 'OpenCode', machine: 'think', color: '#8B5CF6', kind: 'app', open: null, dispatch: null, demoTask: '梳理代码依赖关系' },
  tb5: { name: 'Antigravity', machine: 'think', color: '#22B8CF', kind: 'app', open: null, dispatch: null, demoTask: '调整页面样式' },
  hp1: { name: 'Codex', machine: 'hp', color: '#10A37F', kind: 'app', open: 'codex', dispatch: 'codex' },
  hp2: { name: 'Claude Code', machine: 'hp', color: '#D97757', kind: 'app', open: 'protocol:claude', dispatch: 'claude', off: true },
  hp3: { name: 'ZCode', machine: 'hp', color: '#2F6BFF', kind: 'app', open: 'protocol:zcode', dispatch: null },
  hp4: { name: 'Antigravity', machine: 'hp', color: '#22B8CF', kind: 'app', open: 'protocol:antigravity', dispatch: null },
  hp5: { name: 'Claude CLI', machine: 'hp', color: '#E07B54', kind: 'cli', open: 'terminal:claude', dispatch: 'claude', off: true },
  hp6: { name: 'OpenClaw', machine: 'hp', color: '#F4C430', kind: 'cli', open: 'openclaw-dashboard', dispatch: 'openclaw' },
  hp7: { name: 'Hermes', machine: 'hp', color: '#F28C28', kind: 'cli', open: 'terminal:hermes', dispatch: 'hermes' },
  hp8: { name: 'Pi CLI', machine: 'hp', color: '#E85D9E', kind: 'cli', open: 'terminal:pi', dispatch: 'pi' },
};

// 可以一键飞过去的房间（key 和 Blender 脚本里 R 的键对应）
export const ROOMS = ['living', 'dining', 'kitchen', 'study', 'playroom', 'bedroom2', 'master', 'bath'];
