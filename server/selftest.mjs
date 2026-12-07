// 自检：确认每个本机 AI 的启动器都解析得出来。
//   node server/selftest.mjs            只检查，不开窗口
//   node server/selftest.mjs --launch   再真的开一个 3 秒后自动关闭的终端窗口，验证“打开终端”这条路
import { resolveTools, openTerminal } from './adapters.mjs';

for (const [name, tool] of Object.entries(resolveTools())) {
  console.log(name.padEnd(8), tool.error ? `× ${tool.error}` : `${tool.file} ${tool.pre.join(' ')}`);
}

if (process.argv.includes('--launch')) {
  openTerminal({ name: 'AI 之家 测试' }, 'echo “打开终端”这条路是通的，窗口 3 秒后自动关闭 & timeout /t 3 >nul', false);
  console.log('测试终端窗口已打开');
}
