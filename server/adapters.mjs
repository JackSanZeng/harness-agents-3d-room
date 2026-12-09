// 本机每个 AI 的“打开界面”和“不带界面执行任务”具体怎么调，都写在这里。
// 启动器一律解析成「可执行文件 + 参数」再直接调用，不经过 cmd 的转义，
// 这样中文、引号、换行都能原样传给 AI。
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();
const APPDATA = process.env.APPDATA ?? path.join(HOME, 'AppData', 'Roaming');
const NPM_DIR = path.join(APPDATA, 'npm');
const NODE_DIR = path.dirname(process.execPath);
const HERMES_DIRS = [
  path.join(HOME, 'AppData', 'Local', 'hermes', 'hermes-agent', 'venv', 'Scripts'),
  'D:\\program files\\python\\Scripts',
];
const LAUNCH_DIR = path.join(HERE, 'data', 'launch');

const baseEnv = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
const inheritedPath = baseEnv.Path ?? baseEnv.PATH ?? '';
delete baseEnv.Path;
delete baseEnv.PATH;
baseEnv.PATH = [NPM_DIR, NODE_DIR, ...HERMES_DIRS, inheritedPath].join(';');

const exists = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** 把 npm 的 .cmd 启动器解析成「可执行文件 + 前置参数」 */
function npmTool(name) {
  const launcher = path.join(NPM_DIR, `${name}.cmd`);
  if (!exists(launcher)) throw new Error(`这台电脑上没有安装 ${name}`);
  // 启动器里前面还有一处 "%dp0%\node.exe" 是判断语句，真正要运行的在最后一行，所以取最后一处
  const last = [...fs.readFileSync(launcher, 'utf8').matchAll(/"%dp0%\\([^"\r\n]+\.(?:m?js|exe))"/g)].at(-1);
  if (!last) throw new Error(`看不懂 npm 的启动器 ${launcher}`);
  const target = path.join(NPM_DIR, last[1]);
  if (!exists(target)) throw new Error(`${name} 的启动器指向的文件不存在：${target}`);
  return target.endsWith('.exe') ? { file: target, pre: [] } : { file: process.execPath, pre: [target] };
}

const TOOLS = {
  claude: () => npmTool('claude'),
  codex: () => npmTool('codex'),
  pi: () => npmTool('pi'),
  openclaw: () => npmTool('openclaw'),
  hermes: () => {
    const exe = HERMES_DIRS.map((d) => path.join(d, 'hermes.exe')).find(exists);
    if (!exe) throw new Error('找不到 hermes.exe');
    return { file: exe, pre: [] };
  },
};

// 哪些执行方式真正支持「允许改文件」的开关（P1：适配器自描述，界面按声明渲染）
export const WRITABLE_DISPATCHES = new Set(['claude', 'codex', 'pi']);

/** 诊断用：把每种执行方式解析出来的可执行文件列出来，解析不了的给出原因 */
export function resolveTools() {
  return Object.fromEntries(
    Object.entries(TOOLS).map(([name, make]) => {
      try {
        return [name, make()];
      } catch (err) {
        return [name, { error: err.message }];
      }
    }),
  );
}

/**
 * 不带界面地执行一个任务，返回子进程。输出（含错误输出）通过 onOutput 一段段送出。
 * writable=false 时只给只读权限；true 时允许它改工作目录里的文件。
 */
export function startRun({ dispatch, prompt, dir, writable, onOutput }) {
  const tool = TOOLS[dispatch]();
  let args;
  let cwd = dir;
  let stdin = '';
  switch (dispatch) {
    case 'claude':
      args = [...tool.pre, '-p', prompt, '--output-format', 'text', ...(writable ? ['--permission-mode', 'acceptEdits'] : [])];
      break;
    case 'codex':
      args = [...tool.pre, 'exec', '--skip-git-repo-check', '--sandbox', writable ? 'workspace-write' : 'read-only', '--cd', dir, '-'];
      stdin = prompt;
      break;
    case 'pi':
      args = [...tool.pre, '--print', prompt, '--mode', 'text', ...(writable ? [] : ['--tools', 'read,grep,ls,find'])];
      break;
    case 'hermes':
      args = [...tool.pre, '-z', prompt];
      break;
    case 'openclaw':
      args = [...tool.pre, 'agent', '--message', prompt];
      cwd = HOME;
      break;
    default:
      throw new Error(`不认识的任务执行方式：${dispatch}`);
  }
  const proc = spawn(tool.file, args, { cwd, env: baseEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  // 按 chunk 直接 toString 会把跨 chunk 的多字节汉字切成乱码，用 StringDecoder 攒着解码
  const decoder = new StringDecoder('utf8');
  const feed = (chunk) => onOutput(decoder.write(chunk));
  proc.stdout.on('data', feed);
  proc.stderr.on('data', feed);
  proc.stdin.end(stdin);
  proc.on('close', () => {
    const rest = decoder.end();
    if (rest) onOutput(rest);
  });
  return proc;
}

/** 连同它带起来的子进程一起结束 */
export function killRun(proc) {
  spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { env: baseEnv, windowsHide: true, stdio: 'ignore' }).unref();
}

/** 在后台启动一个不用等结果的程序（比如桌面应用） */
function detached(file, args, raw = false) {
  const proc = spawn(file, args, {
    cwd: HOME,
    env: baseEnv,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    windowsVerbatimArguments: raw,
  });
  proc.on('error', () => {});
  proc.unref();
}

/** 新开一个终端窗口，在里面运行某个命令行 AI。窗口关掉时这个 AI 也就退出了。
 * hold=true：AI 退出后窗口留着（停在“按任意键关闭”），方便看到它最后说的话或报错 */
export function openTerminal(agent, cli, hold = true) {
  fs.mkdirSync(LAUNCH_DIR, { recursive: true });
  const safe = agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';
  const script = path.join(LAUNCH_DIR, `open-${safe}.cmd`);
  const lines = [
    '@echo off',
    'chcp 65001 >nul', // 这个脚本按 UTF-8 保存，先让窗口切到 UTF-8，中文才不乱码
    `title ${agent.name}`,
    `set "PATH=${[NPM_DIR, NODE_DIR, ...HERMES_DIRS].join(';')};%PATH%"`,
    `cd /d "${HOME}"`,
    cli,
  ];
  if (hold) lines.push('echo.', 'echo （已经退出，关闭这个窗口即可）', 'pause >nul');
  fs.writeFileSync(script, lines.join('\r\n'), 'utf8');
  const title = agent.name.replace(/[%"&|<>^]/g, '');
  const wt = path.join(process.env.LOCALAPPDATA ?? path.join(HOME, 'AppData', 'Local'), 'Microsoft', 'WindowsApps', 'wt.exe');
  if (exists(wt)) {
    detached(wt, ['-w', 'new', 'nt', '--title', `"${title}"`, 'cmd.exe', '/k', `"${script}"`], true);
    return '已经在新终端窗口里打开';
  }
  detached('cmd.exe', ['/c', 'start', `"${title}"`, 'cmd.exe', '/k', `"${script}"`], true);
  return '已经在新终端窗口里打开（没装 Windows Terminal，用的是系统自带的命令行窗口）';
}

/** 打开某个 AI 自己的界面。返回一句给用户看的说明 */
export function openAgent(agent) {
  const how = agent.open;
  if (!how) throw new Error(`${agent.name} 现在不能从这台电脑打开`);
  if (how === 'codex' || how === 'openclaw-dashboard') {
    const tool = npmTool(how === 'codex' ? 'codex' : 'openclaw');
    detached(tool.file, [...tool.pre, how === 'codex' ? 'app' : 'dashboard']);
    return how === 'codex' ? '正在打开 Codex 桌面应用' : '正在打开 OpenClaw 控制台';
  }
  if (how.startsWith('protocol:')) {
    detached('rundll32.exe', ['url.dll,FileProtocolHandler', `${how.slice(9)}://`]);
    return `正在打开 ${agent.name}`;
  }
  if (how.startsWith('terminal:')) return openTerminal(agent, how.slice(9));
  throw new Error(`不认识的打开方式：${how}`);
}
