// AI 之家 —— 本机控制服务
// 只监听 127.0.0.1，给网页提供三样东西：任务存储、打开 AI 的界面、把任务派给 AI 执行并把输出实时送回网页。
// 每次请求都要带上启动时生成的令牌，别的网页调不动它。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AGENTS, MACHINES } from '../web/shared/agents.mjs';
import { openAgent, startRun, killRun, WRITABLE_DISPATCHES } from './adapters.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, '..', 'web', 'dist');
const DATA = path.join(HERE, 'data');
const WORK = path.join(os.homedir(), 'AI任务'); // 没填工作目录的任务都在这里有自己的一间
const PORT = Number(process.env.PORT || 8787);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MAX_OUTPUT = 200_000; // 一次执行最多留这么多输出文字
const RUN_TIMEOUT = 30 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const tail = (text, n) => (text.length > n ? `…（前面的省略）\n${text.slice(-n)}` : text);

// CLI 输出里的 ANSI 颜色/光标控制串在 <pre> 里是乱码，统一剥掉；不带回车的 \r（进度条刷屏）也去掉
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const cleanOutput = (text) => text.replace(ANSI_RE, '').replace(/\r(?!\n)/g, '');

// ------------------------------------------------------------ 令牌
fs.mkdirSync(DATA, { recursive: true });
const TOKEN_FILE = path.join(DATA, 'token.txt');
const TOKEN = (() => {
  try {
    return fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  } catch {
    const token = crypto.randomUUID();
    fs.writeFileSync(TOKEN_FILE, token);
    return token;
  }
})();

// ------------------------------------------------------------ 任务
let tasks = [];
try {
  tasks = JSON.parse(fs.readFileSync(path.join(DATA, 'tasks.json'), 'utf8'));
} catch {
  tasks = [];
}
let saveTimer = null;
function saveTasks() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFileSync(path.join(DATA, 'tasks.json'), JSON.stringify(tasks, null, 2)), 300);
}

// 启动对账（P1）：① 服务停止时还在跑的任务，标记为「已中断」；② 给老任务补上排序号
tasks.forEach((t, i) => {
  if (t.lastRun?.status === 'running') {
    t.history = [
      { status: 'interrupted', startedAt: t.lastRun.startedAt, endedAt: Date.now(), note: '服务重启时仍在执行，已标记为中断' },
      ...(t.history ?? []),
    ].slice(0, 5);
    delete t.lastRun;
  }
  if (typeof t.order !== 'number') t.order = i;
});
saveTasks();

const runs = new Map(); // runId → { id, taskId, agent, proc, startedAt, output, timer, dirty }
const listeners = new Set(); // 网页的事件流连接

function snapshot() {
  // 能力表：本机每个 agent 是否可派发、是否支持写文件（界面按声明渲染，P1）
  const caps = {};
  for (const [key, a] of Object.entries(AGENTS)) {
    if (MACHINES[a.machine]?.local) {
      caps[key] = {
        dispatch: !!a.dispatch && !a.off,
        writable: !!a.dispatch && !a.off && WRITABLE_DISPATCHES.has(a.dispatch),
      };
    }
  }
  return {
    tasks: tasks.map((t) => ({ ...t, running: [...runs.values()].some((r) => r.taskId === t.id) })),
    logs: Object.fromEntries([...runs.values()].map((r) => [r.taskId, tail(r.output, 4000)])),
    caps,
  };
}
function broadcast(message) {
  const data = `data: ${JSON.stringify(message)}\n\n`;
  for (const res of listeners) res.write(data);
}
const broadcastState = () => broadcast({ type: 'state', ...snapshot() });

function finishRun(run, status, note = '') {
  if (!runs.has(run.id)) return; // 「出错」和「结束」可能先后各来一次
  runs.delete(run.id);
  clearTimeout(run.timer);
  const task = tasks.find((t) => t.id === run.taskId);
  if (task) {
    delete task.lastRun;
    task.history = [{ status, startedAt: run.startedAt, endedAt: Date.now(), note: note || undefined, output: tail(run.output, 20000) }, ...(task.history ?? [])].slice(0, 5);
    task.updatedAt = Date.now();
    saveTasks();
  }
  broadcastState();
}

function dispatchTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new HttpError(404, '找不到这个任务');
  const agent = AGENTS[task.agent];
  if (!agent) throw new HttpError(400, '这个任务还没有指派给 AI');
  if (agent.off) throw new HttpError(400, `${agent.name} 现在用不了`);
  if (!agent.dispatch) throw new HttpError(400, `${agent.name} 没有「不带界面执行」的入口，只能打开它的界面手动操作`);
  if ([...runs.values()].some((r) => r.agent === task.agent)) throw new HttpError(409, `${agent.name} 正在执行另一个任务，等它做完再派`);
  if (!task.prompt.trim()) throw new HttpError(400, '任务内容是空的');
  if (task.prompt.length > 30000 && !['claude', 'codex'].includes(agent.dispatch))
    throw new HttpError(400, '任务内容超过 3 万字，这个 AI 不支持管道输入，请拆分后再派');

  // 工作目录必须是真实存在的目录（P1：不再静默失败在启动阶段）
  let dir = task.dir.trim();
  if (dir) {
    const full = path.resolve(dir);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) throw new HttpError(400, `工作目录不存在：${dir}`);
  } else {
    dir = path.join(WORK, task.agent);
  }
  fs.mkdirSync(dir, { recursive: true });
  // 「允许改文件」只对支持沙箱开关的执行方式生效（P1：不复选框说了不算）
  const writable = !!task.writable && WRITABLE_DISPATCHES.has(agent.dispatch);
  const run = { id: crypto.randomUUID(), taskId: task.id, agent: task.agent, startedAt: Date.now(), output: '', timer: null, dirty: false };
  run.proc = startRun({
    dispatch: agent.dispatch,
    prompt: task.prompt,
    dir,
    writable,
    onOutput: (text) => {
      run.output = (run.output + cleanOutput(text)).slice(-MAX_OUTPUT);
      run.dirty = true;
    },
  });
  // 运行状态落盘（P1）：服务重启时能识别出「被打断」的任务
  task.lastRun = { startedAt: run.startedAt, status: 'running' };
  task.updatedAt = Date.now();
  saveTasks();
  run.timer = setTimeout(() => {
    killRun(run.proc);
    finishRun(run, 'failed', `超过 ${RUN_TIMEOUT / 60000} 分钟还没结束，已经停止`);
  }, RUN_TIMEOUT);
  run.proc.on('error', (err) => finishRun(run, 'failed', `启动失败：${err.message}`));
  run.proc.on('close', (code) => finishRun(run, code === 0 ? 'done' : 'failed', code === 0 ? '' : `程序退出码 ${code}`));
  runs.set(run.id, run);
  task.updatedAt = Date.now();
  saveTasks();
  broadcastState();
}

function saveTask(input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, '没有收到任务内容');
  const prompt = String(input.prompt ?? '').trim();
  if (!prompt) throw new HttpError(400, '任务内容是空的');
  const now = Date.now();
  let task = tasks.find((t) => t.id === input.id);
  if (!task) {
    task = { id: crypto.randomUUID(), createdAt: now, history: [], order: tasks.reduce((max, x) => Math.max(max, x.order ?? 0), 0) + 1 };
    tasks.push(task);
  } else if ([...runs.values()].some((r) => r.taskId === task.id)) {
    throw new HttpError(409, '这个任务正在执行，不能修改');
  }
  Object.assign(task, {
    title: String(input.title ?? '').trim().slice(0, 80),
    prompt,
    agent: input.agent && AGENTS[input.agent] ? input.agent : null,
    priority: ['high', 'normal', 'low'].includes(input.priority) ? input.priority : 'normal',
    dir: String(input.dir ?? '').trim().slice(0, 300),
    writable: !!input.writable,
    updatedAt: now,
  });
  saveTasks();
  broadcastState();
  return task;
}

function moveTask(id, direction) {
  // 只在同级优先级的邻居之间交换排序号（P1：手动排序不再被优先级排序悄悄盖掉）
  const rank = (p) => ({ high: 0, normal: 1, low: 2 })[p ?? 'normal'];
  const i = tasks.findIndex((t) => t.id === id);
  if (i < 0) return;
  let j = i + direction;
  while (j >= 0 && j < tasks.length && rank(tasks[j].priority) !== rank(tasks[i].priority)) j += direction;
  if (j < 0 || j >= tasks.length) return;
  const a = tasks[i];
  const b = tasks[j];
  [a.order, b.order] = [b.order ?? j, a.order ?? i];
  saveTasks();
  broadcastState();
}

// ------------------------------------------------------------ HTTP
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function authed(req, url) {
  if (req.headers.origin && req.headers.origin !== ORIGIN) return false;
  return req.headers['x-ai-house-token'] === TOKEN || url.searchParams.get('k') === TOKEN;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
    if (chunks.reduce((n, c) => n + c.length, 0) > 1_000_000) throw new HttpError(413, '请求太大了');
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, '请求的内容不是合法的 JSON');
  }
}

function serveFile(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const file = path.normalize(path.join(DIST, relative));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(fs.existsSync(path.join(DIST, 'index.html')) ? 404 : 503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(fs.existsSync(path.join(DIST, 'index.html')) ? '没有这个文件' : '还没有构建网页。在 web 目录里执行一次 npm run build。');
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': file.endsWith('index.html') ? 'no-cache' : 'max-age=3600',
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  try {
    if (!url.pathname.startsWith('/api/')) return serveFile(res, url.pathname);
    if (!authed(req, url)) throw new HttpError(401, '令牌不对：请用启动脚本打开的网址，或者重新双击 start-control.cmd');
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'state', ...snapshot() })}\n\n`);
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, snapshot());
    if (req.method === 'GET' && url.pathname === '/api/runs/log') {
      const run = [...runs.values()].find((r) => r.taskId === url.searchParams.get('taskId'));
      return send(res, 200, { output: run ? run.output : '' });
    }
    if (req.method !== 'POST') throw new HttpError(405, '不支持的请求');
    const body = await readBody(req);
    switch (url.pathname) {
      case '/api/task':
        return send(res, 200, { task: saveTask(body.task) });
      case '/api/task/delete': {
        // 运行中的任务先停掉再删，不然子进程会变成没人管的孤儿
        const run = [...runs.values()].find((r) => r.taskId === body.id);
        if (run) {
          killRun(run.proc);
          finishRun(run, 'failed', '随任务删除而终止');
        }
        const i = tasks.findIndex((t) => t.id === body.id);
        if (i >= 0) tasks.splice(i, 1);
        saveTasks();
        broadcastState();
        return send(res, 200, { ok: true });
      }
      case '/api/task/move':
        moveTask(String(body.id), Number(body.dir) < 0 ? -1 : 1);
        return send(res, 200, snapshot());
      case '/api/dispatch':
        dispatchTask(String(body.id));
        return send(res, 200, { ok: true });
      case '/api/stop': {
        const run = [...runs.values()].find((r) => r.taskId === body.taskId);
        if (run) {
          killRun(run.proc);
          finishRun(run, 'failed', '被手动停止');
        }
        return send(res, 200, { ok: true });
      }
      case '/api/open': {
        const agent = AGENTS[String(body.agent)];
        if (!agent) throw new HttpError(404, '没有这个 AI');
        if (agent.off) throw new HttpError(400, `${agent.name} 现在用不了`);
        return send(res, 200, { ok: true, message: openAgent(agent) });
      }
      default:
        throw new HttpError(404, '没有这个接口');
    }
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    if (res.headersSent) return res.end();
    send(res, err instanceof HttpError ? err.status : 500, { error: err instanceof HttpError ? err.message : `服务出错：${err.message}` });
  }
});

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

// 每隔一小会儿把正在执行的任务的新输出推给网页
setInterval(() => {
  for (const run of runs.values()) {
    if (!run.dirty) continue;
    run.dirty = false;
    broadcast({ type: 'log', taskId: run.taskId, output: tail(run.output, 2000) });
  }
}, 300);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`端口 ${PORT} 已被占用：控制服务可能已经开着了。直接打开 ${ORIGIN}/?k=${TOKEN}`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const entry = `${ORIGIN}/?k=${TOKEN}`;
  console.log(`AI 之家 控制服务已启动`);
  console.log(`网页地址：${entry}`);
  console.log(`关闭这个窗口即停止。`);
  if (process.argv.includes('--open')) execFile('rundll32.exe', ['url.dll,FileProtocolHandler', entry], () => {});
});
