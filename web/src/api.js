// 网页和本机控制服务（server/server.mjs）之间的通信。
// 服务只认带令牌的请求；令牌来自启动脚本打开的网址里的 ?k=，第一次访问后记在浏览器里。
import { t } from './i18n.js';

const TOKEN_KEY = 'ai-house-token';
const fromUrl = new URLSearchParams(location.search).get('k');
if (fromUrl) localStorage.setItem(TOKEN_KEY, fromUrl);
const token = localStorage.getItem(TOKEN_KEY) ?? '';

async function call(pathname, body) {
  let res;
  try {
    res = await fetch(`/api/${pathname}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-ai-house-token': token, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(t('err.cantReach'));
  }
  // 没有控制服务时，静态服务器会把网页本身当作响应返回，所以必须确认拿到的是 JSON
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok || !isJson) {
    throw new Error(data.error || (res.status === 401 ? t('err.token') : t('err.noServer')));
  }
  return data;
}

const api = {
  available: false,
  async ping() {
    try {
      await call('state');
      this.available = true;
    } catch {
      this.available = false;
    }
    return this.available;
  },
  state: () => call('state'),
  saveTask: (task) => call('task', { task }),
  deleteTask: (id) => call('task/delete', { id }),
  moveTask: (id, dir) => call('task/move', { id, dir }),
  dispatch: (id) => call('dispatch', { id }),
  stop: (taskId) => call('stop', { taskId }),
  open: (agent) => call('open', { agent }),
};

/** 订阅服务推送：任务变化和执行输出 */
export function connectEvents(onEvent, onStatus) {
  const source = new EventSource(`/api/events?k=${encodeURIComponent(token)}`);
  source.onopen = () => onStatus(true);
  source.onerror = () => onStatus(false);
  source.onmessage = (e) => onEvent(JSON.parse(e.data));
  return source;
}

export { api };
