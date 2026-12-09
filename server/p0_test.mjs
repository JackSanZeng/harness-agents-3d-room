// P0 修复的三项单元验证：
//   1. StringDecoder 跨 chunk 的 UTF-8 解码（“你” = E4 BD A3 拆成三段喂入）
//   2. ANSI 剥离 + 仅去掉不带回车的 \r（CRLF 要保留）
//   3. 动画轨道按第一段全等匹配（mac1 不得撞上 mac10）
import { StringDecoder } from 'node:string_decoder';

let bad = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`);
  if (!ok) bad++;
};

// 1. 跨 chunk 解码（“你” = E4 BD A0 拆成三段喂入）
const d = new StringDecoder('utf8');
const out = d.write(Buffer.from([0xe4])) + d.write(Buffer.from([0xbd])) + d.write(Buffer.from([0xa0])) + d.end();
check('StringDecoder 跨 chunk 解出「你」', out === '你', JSON.stringify(out));

// 2. ANSI 剥离
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const clean = (s) => s.replace(ANSI_RE, '').replace(/\r(?!\n)/g, '');
const a = clean('\x1b[32mOK\x1b[0m\r\nline2\x1b[2K\x1b[1;31m');
check('ANSI 剥离且保留 CRLF', a === 'OK\r\nline2', JSON.stringify(a));
const b = clean('进度\r进度\r进度\r\n完成');
check('孤立 \\r 去掉、\\r\\n 保留', b === '进度进度进度\r\n完成', JSON.stringify(b));

// 3. 轨道匹配
const isMine = (key) => (n) => n.startsWith(`Bot_${key}.`) || (n.includes('_') && n.slice(0, n.indexOf('_')) === key);
check('mac1 不匹配 mac10 的轨道', !isMine('mac1')('mac10_ArmL.quaternion'));
check('mac1 匹配自己的轨道', isMine('mac1')('mac1_ArmL.quaternion') && isMine('mac1')('Bot_mac1.position'));
check('mac10 匹配自己的轨道', isMine('mac10')('mac10_ArmL.quaternion'));

process.exit(bad ? 1 : 0);
