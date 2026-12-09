// 界面多语言：默认英文，可切换中文。语言存 localStorage，网址里带 lang=zh/en 可强制。
// t(key) 取词；{x} 占位符用 vars 替换。服务端返回的中文消息用 tServer() 按规则转成英文。

const STR = {
  'app.title': ['AI House', 'AI 之家'],
  'app.langName': ['中文', 'English'], // 按钮上显示“另一种语言”的名字
  'loading.text': ['Loading the house…', '正在加载房子…'],

  'view.overview': ['Overview', '总览'],
  'view.aiZone': ['Living-room desks', '客厅工位'],
  'view.study': ['Study', '书房'],
  'view.rooms': ['Rooms', '房间'],

  'tip.tasks': ['Task board', '任务看板'],
  'tip.mode': ['Cutaway / full house', '剖切 / 完整房屋'],
  'tip.labels': ['Toggle labels', '标签开关'],
  'tip.lang': ['切换到中文', 'Switch to English'],

  'machine.mac': ['Mac mini', 'Mac mini'],
  'machine.think': ['ThinkBook', 'ThinkBook'],
  'machine.hp': ['Desktop PC', '台式电脑'],

  'room.study': ['Study', '书房'],
  'room.kitchen': ['Kitchen', '厨房'],
  'room.dining': ['Dining room', '餐厅'],
  'room.playroom': ['Playroom', '玩具房'],
  'room.bedroom2': ['Bedroom 2', '次卧'],
  'room.living': ['Living room', '客厅'],
  'room.corridor': ['Corridor', '走廊'],
  'room.entry': ['Entry', '玄关'],
  'room.bath': ['Bathroom', '洗手间'],
  'room.master': ['Master bedroom', '主卧'],
  'room.balcony1': ['Balcony', '小阳台'],
  'room.balcony2': ['Balcony', '阳台'],

  'status.typing': ['Working', '执行任务中'],
  'status.idle': ['Idle', '空闲'],
  'status.celebrate': ['Just finished', '刚完成一项'],
  'status.demo': ['Demo', '演示中'],
  'status.unavailable': ['Unavailable', '不可用'],
  'status.running': ['Running', '执行中'],
  'status.todo': ['To do', '待办'],
  'status.doneAt': ['Done {t}', '完成 {t}'],
  'status.failedAt': ['Failed {t}', '失败 {t}'],
  'status.interrupted': ['Interrupted', '已中断'],

  'panel.liveTitle': ['Live status', 'AI 工作现场'],
  'group.local': ['Local, operable', '本机，可操作'],
  'group.remote': ['Remote — not linked', '远程未接'],
  'legend.working': ['Working', '工作中'],
  'legend.idle': ['Idle', '空闲'],
  'legend.done': ['Done', '完成'],

  'btn.back': ['← Back', '← 返回'],
  'btn.open': ['Open', '打开'],
  'btn.openTerminal': ['Open terminal', '打开终端'],
  'btn.openConsole': ['Open console', '打开控制台'],
  'btn.dispatch': ['Dispatch', '派发'],
  'btn.stop': ['Stop', '停止'],
  'btn.run': ['Run', '执行'],
  'btn.output': ['Log', '输出'],
  'btn.collapse': ['Hide', '收起'],
  'btn.edit': ['Edit', '改'],
  'btn.save': ['Save', '保存'],
  'btn.add': ['Add', '添加'],
  'btn.cancel': ['Cancel', '取消'],
  'btn.newTask': ['＋ New task', '＋ 新建任务'],

  'h.dispatch': ['Dispatch a task', '派任务'],
  'h.running': ['Running', '正在执行'],
  'h.lastOutput': ['Last output', '上次输出'],
  'h.done': ['completed', '已完成'],

  'ph.title': ['Title (optional)', '任务名（可留空）'],
  'ph.prompt': ['What should it do?', '要它做什么？'],
  'ph.dir': ['Working directory (blank = default)', '工作目录（留空用默认）'],
  'form.assign': ['Assign', '指派'],
  'form.priority': ['Priority', '优先级'],
  'form.allowEdits': ['Allow file edits', '允许改文件'],
  'form.noEdits': ['This agent always runs read-only', '这个 AI 只能只读执行'],
  'prio.high': ['High', '高'],
  'prio.normal': ['Med', '中'],
  'prio.low': ['Low', '低'],

  'task.untitled': ['Untitled task', '未命名任务'],
  'task.reassign': ['Reassign to…', '改派给谁'],
  'task.confirmDelete': ['Delete this task?', '删除这个任务？'],
  'tasks.none': ['No tasks yet', '还没有任务'],
  'tasks.serverDown': ['Control service is not running — read-only', '控制服务没启动，只能看'],

  'note.remote': ['On a remote machine — not linked yet', '在家里，远程通道还没接'],
  'note.uiOnly': ['No headless entry point — open its UI and paste the task', '没有无界面入口，打开它的界面把任务贴进去'],
  'note.off': ['Claude is switched off in the config', '配置里 Claude 目前是关闭的'],

  'dash.title': ['AI Workbench — click here to manage tasks', 'AI 工作台 · 点这里调整任务'],
  'dash.busy': ['{n} working · {m} completed', '{n} 个执行任务中 · 累计完成 {m}'],
  'dash.demoTag': [' (demo)', '（演示）'],

  'err.cantReach': ['Cannot reach the control service', '连不上控制服务'],
  'err.token': ['Invalid token', '令牌不对'],
  'err.noServer': ['No control service behind this page', '这里没有控制服务'],
  'app.errorPrefix': ['Error: ', '出错了：'],
  'msg.dispatched': ['Dispatched — now running', '已经派出去，开始执行'],
  'msg.stopped': ['Stopped', '已经停止'],
};

let lang = 'en';
try {
  lang = localStorage.getItem('ai-house-lang') === 'zh' ? 'zh' : 'en';
} catch {}

export const getLang = () => lang;

export function setLang(next) {
  lang = next === 'zh' ? 'zh' : 'en';
  try {
    localStorage.setItem('ai-house-lang', lang);
  } catch {}
}

export function t(key, vars) {
  const pair = STR[key];
  let text = pair ? pair[lang === 'zh' ? 1 : 0] : key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, v);
  return text;
}

// 服务端返回的消息是中文的，英文界面下按规则翻译；认不出的原样显示
const SERVER_RULES = [
  [/令牌不对[^`]*/, 'Invalid or missing token — open the URL printed by start-control.cmd.'],
  [/没有这个任务/, 'Task not found'],
  [/还没有指派给 AI/, 'No agent assigned yet'],
  [/^(.*) 现在用不了$/, '$1 is currently unavailable'],
  [/没有「不带界面执行」的入口[^`]*/, 'No headless entry point — open its UI and paste the task'],
  [/^(.*) 正在执行另一个任务，等它做完再派$/, '$1 is busy with another task — wait for it to finish'],
  [/任务内容是空的/, 'Task prompt is empty'],
  [/这个任务正在执行，不能修改/, 'The task is running and cannot be modified'],
  [/工作目录不存在：(.*)/, 'Working directory does not exist: $1'],
  [/任务内容超过 3 万字[^`]*/, 'Prompt is over 30k characters and this agent has no stdin mode — split the task'],
  [/^启动失败：(.*)$/, 'Launch failed: $1'],
  [/^程序退出码 (\d+)$/, 'process exited with code $1'],
  [/超过 30 分钟还没结束，已经停止/, 'Timed out after 30 minutes and was stopped'],
  [/被手动停止/, 'Stopped manually'],
  [/随任务删除而终止/, 'Terminated because the task was deleted'],
  [/服务重启时仍在执行，已标记为中断/, 'Still running when the service restarted — marked as interrupted'],
  [/^正在打开 (.+)$/, 'Opening $1'],
  [/^已经在新终端窗口里打开（[^）]*）$/, 'Opened in a new terminal window (system console, Windows Terminal not found)'],
  [/^已经在新终端窗口里打开$/, 'Opened in a new terminal window'],
  [/没有这个 AI/, 'Unknown agent'],
  [/现在不能从这台电脑打开/, 'Cannot be opened from this machine'],
  [/不认识的打开方式：(.*)/, 'Unknown open mode: $1'],
  [/这台电脑上没有安装 (.*)/, '$1 is not installed on this machine'],
  [/看不懂 npm 的启动器 (.*)/, 'Cannot parse the npm launcher: $1'],
  [/的启动器指向的文件不存在：(.*)/, 'launcher target is missing: $1'],
  [/找不到 hermes\.exe/, 'hermes.exe not found'],
  [/不认识的任务执行方式：(.*)/, 'Unknown dispatch mode: $1'],
];

export function tServer(text) {
  if (lang !== 'zh' && typeof text === 'string') {
    for (const [re, to] of SERVER_RULES) if (re.test(text)) return text.replace(re, to);
  }
  return text;
}
