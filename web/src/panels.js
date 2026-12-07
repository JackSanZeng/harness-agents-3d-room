// 右侧面板：总览、电脑、AI 操作、任务看板。
// 原则：少字。能用图标和悬浮提示表达的，就不写成段落。
import { AGENTS, MACHINES } from '../shared/agents.mjs';

const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (ms) => (ms ? new Date(ms).toTimeString().slice(0, 8) : '');
const tail = (text, n) => (text.length > n ? `…${text.slice(-n)}` : text);
const PRIORITY = { high: '高', normal: '中', low: '低' };
const RANK = { high: 0, normal: 1, low: 2 };
const lastRun = (task) => task.history?.[0];

const note = (text, tone = '') => `<p class="note ${tone}">${esc(text)}</p>`;
const back = (label = '返回') => `<button class="back" data-act="back">← ${label}</button>`;

const openLabel = (agent) => (agent.open?.startsWith('terminal:') ? '打开终端' : '打开');

function taskStatus(task) {
  if (task.running) return { text: '执行中', color: '#2f6bff' };
  const run = lastRun(task);
  if (!run) return { text: '待办', color: '#98a3b0' };
  return run.status === 'done' ? { text: `完成 ${clock(run.endedAt)}`, color: '#2fbf8f' } : { text: `失败 ${clock(run.endedAt)}`, color: '#e5484d' };
}

function agentOptions(selected) {
  const groups = {};
  for (const [key, agent] of Object.entries(AGENTS)) (groups[agent.machine] ??= []).push([key, agent]);
  return (
    '<option value="">未指派</option>' +
    Object.entries(groups)
      .map(
        ([machine, list]) =>
          `<optgroup label="${esc(MACHINES[machine].name)}">` +
          list.map(([key, a]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${esc(a.name)}</option>`).join('') +
          '</optgroup>',
      )
      .join('')
  );
}

function collect(form) {
  const f = new FormData(form);
  return {
    id: f.get('id') || undefined,
    title: f.get('title'),
    prompt: f.get('prompt'),
    agent: f.get('agent') || null,
    priority: f.get('priority') ?? 'normal',
    dir: f.get('dir'),
    writable: f.get('writable') === 'on',
  };
}

function taskForm(task = {}) {
  return `
    <form class="stack" data-form="task">
      <input type="hidden" name="id" value="${esc(task.id ?? '')}" />
      <input name="title" maxlength="80" placeholder="任务名（可留空）" value="${esc(task.title ?? '')}" />
      <textarea name="prompt" rows="3" placeholder="要它做什么？" required>${esc(task.prompt ?? '')}</textarea>
      <div class="pair">
        <label>指派<select name="agent">${agentOptions(task.agent)}</select></label>
        <label>优先级<select name="priority">${Object.entries(PRIORITY)
          .map(([k, v]) => `<option value="${k}" ${k === (task.priority ?? 'normal') ? 'selected' : ''}>${v}</option>`)
          .join('')}</select></label>
      </div>
      <input name="dir" placeholder="工作目录（留空用默认）" value="${esc(task.dir ?? '')}" />
      <label class="check"><input type="checkbox" name="writable" ${task.writable ? 'checked' : ''} />允许改文件</label>
      <div class="pair"><button class="primary" type="submit">${task.id ? '保存' : '添加'}</button>${
        task.id ? '<button type="button" data-act="cancel-edit">取消</button>' : ''
      }</div>
    </form>`;
}

// ------------------------------------------------------------ 总览
function overviewView(ctx) {
  const groups = Object.entries(MACHINES)
    .map(([key, m]) => {
      const list = Object.entries(AGENTS)
        .filter(([, a]) => a.machine === key)
        .map(([k, a]) => {
          const st = ctx.statusOf(k);
          return `<div class="ai" title="${esc(a.name)} · ${st.text}${a.off ? ' · 现在用不了' : ''}">
            <i class="dot" style="--theme:${a.color};--state:${st.color}"></i>
            <button class="nm" data-act="agent" data-id="${k}">${esc(a.name)}</button>
            <span class="st" style="--state:${st.color}">${st.text}</span>
          </div>`;
        })
        .join('');
      const local = m.local;
      return `<div class="group ${local ? 'clickable' : ''}" ${local ? `data-act="computer" data-id="${key}"` : ''} title="${local ? '打开这台电脑' : '远程通道还没接'}">
        <div class="group-head"><b>${esc(m.name)}</b><span>${local ? '可操作' : '远程未接'}</span></div>
        ${list}
      </div>`;
    })
    .join('');
  return `<h2>AI 工作现场</h2>${groups}
    <div class="legend">
      <span><i style="background:#2fbf8f"></i>工作中</span>
      <span><i style="background:#98a3b0"></i>空闲</span>
      <span><i style="background:#f5b301"></i>完成</span>
    </div>`;
}

// ------------------------------------------------------------ 电脑面板
function computerView(ctx) {
  const key = ctx.view.computer;
  const m = MACHINES[key];
  if (!m) return overviewView(ctx);
  const rows = Object.entries(AGENTS)
    .filter(([, a]) => a.machine === key)
    .map(([k, a]) => {
      const st = ctx.statusOf(k);
      const canOpen = m.local && !!a.open && !a.off;
      return `<div class="ai" title="${esc(a.name)} · ${a.kind === 'app' ? '桌面应用' : '命令行'}${a.off ? ' · 现在用不了' : ''}">
        <i class="dot" style="--theme:${a.color};--state:${st.color}"></i>
        <button class="nm" data-act="agent" data-id="${k}">${esc(a.name)}</button>
        ${canOpen ? `<button class="mini ghost" data-act="open-ui" data-id="${k}">${openLabel(a)}</button>` : ''}
        <span class="st" style="--state:${st.color}">${st.text}</span>
      </div>`;
    })
    .join('');
  return `${back()}<h2>${esc(m.name)}</h2>
    <p class="sub">${m.place} · ${m.local ? '本机' : '远程未接'}${m.note ? ` · ${esc(m.note)}` : ''}</p>
    ${ctx.messages()}${rows}`;
}

// ------------------------------------------------------------ AI 操作面板
function agentView(ctx) {
  const key = ctx.view.selected;
  const a = AGENTS[key];
  const m = MACHINES[a?.machine];
  if (!a || !m) return overviewView(ctx);
  const st = ctx.statusOf(key);
  const canOpen = m.local && !!a.open && !a.off;
  const canDispatch = m.local && !!a.dispatch && !a.off;
  const mine = ctx.control.tasks.filter((t) => t.agent === key);
  const running = mine.find((t) => t.running);
  const latest = running ?? mine.find((t) => lastRun(t));
  const log = running ? tail(ctx.control.logs[running.id] ?? '', 3000) : latest ? tail(lastRun(latest)?.output ?? '', 4000) : '';

  let why = '';
  if (a.off) why = a.off;
  else if (!m.local) why = '远程通道还没接';
  else if (!canDispatch) why = '只能打开界面';

  return `${back()}
    <h2><i class="avatar" style="--theme:${a.color}"></i>${esc(a.name)}</h2>
    <p class="sub">${esc(m.name)} · ${m.place} · ${a.kind === 'app' ? '应用' : 'CLI'}</p>
    <p class="status" style="--state:${st.color}">● ${st.text}${a.dispatch && !a.off ? ` · 完成 ${ctx.doneOf(key)}` : ''}</p>
    ${ctx.messages()}
    ${why ? note(why) : ''}
    ${canOpen ? `<button class="wide" data-act="open-ui" data-id="${key}">${openLabel(a)}</button>` : ''}
    ${canDispatch ? `<h3>派任务</h3>
      <form class="stack" data-form="quick" data-agent="${key}">
        <textarea name="prompt" rows="3" placeholder="要它做什么？" required></textarea>
        <input name="dir" placeholder="工作目录（留空用默认）" />
        <label class="check"><input type="checkbox" name="writable" />允许改文件</label>
        <button class="primary" type="submit">派发</button>
      </form>` : ''}
    ${log ? `<h3>${running ? '执行中' : '上次输出'}</h3><pre class="log" ${running ? `data-log-for="${running.id}"` : ''}>${esc(log)}</pre>` : ''}`;
}

// ------------------------------------------------------------ 任务看板
function taskCard(ctx, t) {
  const st = taskStatus(t);
  const agent = AGENTS[t.agent];
  const open = ctx.view.openLog === t.id;
  const output = t.running ? tail(ctx.control.logs[t.id] ?? '', 1600) : tail(lastRun(t)?.output ?? '', 4000);
  // 没有标题就用正文开头当标题，避免只显示一个数字
  const title = t.title || t.prompt.slice(0, 20) || '未命名任务';
  return `<div class="task ${t.running ? 'running' : ''}">
    <div class="task-head">
      <span class="prio p-${esc(t.priority ?? 'normal')}">${PRIORITY[t.priority ?? 'normal']}</span>
      <b title="${esc(t.title || t.prompt)}">${esc(title)}</b>
      <em style="--state:${st.color}">${st.text}</em>
    </div>
    <div class="task-body" title="${esc(t.prompt)}">${esc(t.prompt)}</div>
    <label class="task-assign"><select data-assign data-id="${t.id}" title="改派给谁">${agentOptions(t.agent)}</select></label>
    <div class="task-row">
      ${
        t.running
          ? `<button class="mini" data-act="stop" data-id="${t.id}">停止</button>`
          : agent?.dispatch && !agent.off
            ? `<button class="mini primary" data-act="dispatch" data-id="${t.id}">执行</button>`
            : ''
      }
      ${output ? `<button class="mini ghost" data-act="toggle-log" data-id="${t.id}" title="查看输出">${open ? '收起' : '输出'}</button>` : ''}
      <button class="mini ghost" data-act="edit" data-id="${t.id}" title="编辑任务">改</button>
      <button class="mini ghost" data-act="up" data-id="${t.id}" title="上移">↑</button>
      <button class="mini ghost" data-act="down" data-id="${t.id}" title="下移">↓</button>
      <button class="mini ghost" data-act="delete" data-id="${t.id}" title="删除">✕</button>
    </div>
    ${(open || t.running) && output ? `<pre class="log" ${t.running ? `data-log-for="${t.id}"` : ''}>${esc(output)}</pre>` : ''}
  </div>`;
}

function tasksView(ctx) {
  const { tasks, available } = ctx.control;
  const editing = ctx.view.editing;
  const sorted = tasks
    .map((t, i) => [t, i])
    .sort((a, b) => RANK[a[0].priority ?? 'normal'] - RANK[b[0].priority ?? 'normal'] || a[1] - b[1])
    .map(([t]) => t);
  return `${back()}<h2>任务看板</h2>
    ${ctx.messages()}
    ${!available ? note('控制服务没启动，只能看') : editing ? taskForm(editing === 'new' ? {} : (tasks.find((t) => t.id === editing) ?? {})) : '<button class="wide" data-act="new">＋ 新建任务</button>'}
    ${sorted.length ? sorted.map((t) => taskCard(ctx, t)).join('') : available ? '<p class="sub">还没有任务</p>' : ''}`;
}

// ------------------------------------------------------------ 入口
export function renderPanel(el, ctx) {
  const { panel, computer, selected } = ctx.view;
  el.innerHTML = panel === 'tasks' ? tasksView(ctx) : computer ? computerView(ctx) : selected ? agentView(ctx) : overviewView(ctx);
  wire(el, ctx);
}

function wire(el, ctx) {
  el.onclick = (e) => {
    const target = e.target.closest('[data-act]');
    if (!target || target.disabled) return;
    const { act, id } = target.dataset;
    const A = ctx.actions;
    if (act === 'back') A.showOverview();
    else if (act === 'computer') A.showComputer(id);
    else if (act === 'agent') A.showAgent(id);
    else if (act === 'open-ui') A.open(id);
    else if (act === 'dispatch') A.dispatch(id);
    else if (act === 'stop') A.stop(id);
    else if (act === 'up') A.move(id, -1);
    else if (act === 'down') A.move(id, 1);
    else if (act === 'edit') A.edit(id);
    else if (act === 'new') A.edit('new');
    else if (act === 'cancel-edit') A.edit(null);
    else if (act === 'toggle-log') A.toggleLog(id);
    else if (act === 'delete' && window.confirm('删除这个任务？')) A.remove(id);
  };
  el.onchange = (e) => {
    const select = e.target.closest('select[data-assign]');
    if (select) ctx.actions.assign(select.dataset.id, select.value || null);
  };
  el.onsubmit = (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.form === 'task') ctx.actions.save(collect(form));
    else ctx.actions.quickDispatch(form.dataset.agent, collect(form));
  };
}
