// 右侧面板：总览、电脑、AI 操作、任务看板。
// 原则：少字。能用图标和悬浮提示表达的，就不写成段落。
// 所有界面文案经 i18n.js 的 t()；服务端返回的消息经 ctx.messages() 里转译。
import { AGENTS, MACHINES } from '../shared/agents.mjs';
import { t, getLang } from './i18n.js';

const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (ms) => (ms ? new Date(ms).toTimeString().slice(0, 8) : '');
const tail = (text, n) => (text.length > n ? `…${text.slice(-n)}` : text);
const RANK = { high: 0, normal: 1, low: 2 };
const lastRun = (task) => task.history?.[0];
const zh = () => getLang() === 'zh';
const machineName = (m) => (zh() ? m.name : m.nameEn ?? m.name);
const machinePlace = (m) => (zh() ? m.place : m.placeEn ?? m.place);
const machineNote = (m) => (zh() ? m.note : m.noteEn ?? m.note) ?? '';

const note = (text, tone = '') => `<p class="note ${tone}">${esc(text)}</p>`;
const back = () => `<button class="back" data-act="back">${t('btn.back')}</button>`;

const openLabel = (agent) => (agent.open?.startsWith('terminal:') ? t('btn.openTerminal') : t('btn.open'));

function taskStatus(task) {
  if (task.running) return { text: t('status.running'), color: '#2f6bff' };
  const run = lastRun(task);
  if (!run) return { text: t('status.todo'), color: '#98a3b0' };
  if (run.status === 'done') return { text: t('status.doneAt', { t: clock(run.endedAt) }), color: '#2fbf8f' };
  if (run.status === 'interrupted') return { text: t('status.interrupted'), color: '#e5953f' };
  return { text: t('status.failedAt', { t: clock(run.endedAt) }), color: '#e5484d' };
}

function agentOptions(selected) {
  const groups = {};
  for (const [key, agent] of Object.entries(AGENTS)) (groups[agent.machine] ??= []).push([key, agent]);
  return (
    `<option value="">${esc(t('form.assign') === 'Assign' ? 'Unassigned' : '未指派')}</option>` +
    Object.entries(groups)
      .map(
        ([machine, list]) =>
          `<optgroup label="${esc(machineName(MACHINES[machine]))}">` +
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

const prioLabel = (p) => t(`prio.${p ?? 'normal'}`);

/** 这个 agent 支持写文件吗：看控制服务上报的能力表（P1：适配器自描述） */
function writableCap(ctx, agentKey) {
  const a = AGENTS[agentKey];
  if (!a?.dispatch) return false;
  return ctx.control.caps?.[agentKey]?.writable ?? false;
}

function writableField(ctx, agentKey, checked) {
  if (!writableCap(ctx, agentKey)) return `<label class="check"><input type="checkbox" disabled />${esc(t('form.noEdits'))}</label>`;
  return `<label class="check"><input type="checkbox" name="writable" ${checked ? 'checked' : ''} />${esc(t('form.allowEdits'))}</label>`;
}

function taskForm(ctx, task = {}) {
  return `
    <form class="stack" data-form="task">
      <input type="hidden" name="id" value="${esc(task.id ?? '')}" />
      <input name="title" maxlength="80" placeholder="${esc(t('ph.title'))}" value="${esc(task.title ?? '')}" />
      <textarea name="prompt" rows="3" placeholder="${esc(t('ph.prompt'))}" required>${esc(task.prompt ?? '')}</textarea>
      <div class="pair">
        <label>${esc(t('form.assign'))}<select name="agent">${agentOptions(task.agent)}</select></label>
        <label>${esc(t('form.priority'))}<select name="priority">${['high', 'normal', 'low']
          .map((k) => `<option value="${k}" ${k === (task.priority ?? 'normal') ? 'selected' : ''}>${esc(prioLabel(k))}</option>`)
          .join('')}</select></label>
      </div>
      <input name="dir" placeholder="${esc(t('ph.dir'))}" value="${esc(task.dir ?? '')}" />
      ${writableField(ctx, task.agent, task.writable)}
      <div class="pair"><button class="primary" type="submit">${task.id ? esc(t('btn.save')) : esc(t('btn.add'))}</button>${
        task.id ? `<button type="button" data-act="cancel-edit">${esc(t('btn.cancel'))}</button>` : ''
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
          return `<div class="ai" title="${esc(a.name)} · ${esc(st.text)}">
            <i class="dot" style="--theme:${a.color};--state:${st.color}"></i>
            <button class="nm" data-act="agent" data-id="${k}">${esc(a.name)}</button>
            <span class="st" style="--state:${st.color}">${esc(st.text)}</span>
          </div>`;
        })
        .join('');
      const local = m.local;
      return `<div class="group ${local ? 'clickable' : ''}" ${local ? `data-act="computer" data-id="${key}"` : ''}>
        <div class="group-head"><b>${esc(machineName(m))}</b><span>${local ? esc(t('group.local')) : esc(t('group.remote'))}</span></div>
        ${list}
      </div>`;
    })
    .join('');
  return `<h2>${esc(t('panel.liveTitle'))}</h2>${groups}
    <div class="legend">
      <span><i style="background:#2fbf8f"></i>${esc(t('legend.working'))}</span>
      <span><i style="background:#98a3b0"></i>${esc(t('legend.idle'))}</span>
      <span><i style="background:#f5b301"></i>${esc(t('legend.done'))}</span>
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
      return `<div class="ai" title="${esc(a.name)} · ${a.kind === 'app' ? 'app' : 'CLI'}">
        <i class="dot" style="--theme:${a.color};--state:${st.color}"></i>
        <button class="nm" data-act="agent" data-id="${k}">${esc(a.name)}</button>
        ${canOpen ? `<button class="mini ghost" data-act="open-ui" data-id="${k}">${esc(openLabel(a))}</button>` : ''}
        <span class="st" style="--state:${st.color}">${esc(st.text)}</span>
      </div>`;
    })
    .join('');
  return `${back()}<h2>${esc(machineName(m))}</h2>
    <p class="sub">${esc(machinePlace(m))} · ${m.local ? esc(t('group.local')) : esc(t('group.remote'))}${machineNote(m) ? ` · ${esc(machineNote(m))}` : ''}</p>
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
  const mine = ctx.control.tasks.filter((tk) => tk.agent === key);
  const running = mine.find((tk) => tk.running);
  const latest = running ?? mine.find((tk) => lastRun(tk));
  const log = running ? tail(ctx.control.logs[running.id] ?? '', 3000) : latest ? tail(lastRun(latest)?.output ?? '', 4000) : '';

  let why = '';
  if (a.off) why = t('note.off');
  else if (!m.local) why = t('note.remote');
  else if (!canDispatch) why = t('note.uiOnly');

  return `${back()}
    <h2><i class="avatar" style="--theme:${a.color}"></i>${esc(a.name)}</h2>
    <p class="sub">${esc(machineName(m))} · ${esc(machinePlace(m))} · ${a.kind === 'app' ? 'app' : 'CLI'}</p>
    <p class="status" style="--state:${st.color}">● ${esc(st.text)}${canDispatch ? ` · ${esc(t('h.done'))} ${ctx.doneOf(key)}` : ''}</p>
    ${ctx.messages()}
    ${why ? note(why) : ''}
    ${canOpen ? `<button class="wide" data-act="open-ui" data-id="${key}">${esc(openLabel(a))}</button>` : ''}
    ${canDispatch ? `<h3>${esc(t('h.dispatch'))}</h3>
      <form class="stack" data-form="quick" data-agent="${key}">
        <textarea name="prompt" rows="3" placeholder="${esc(t('ph.prompt'))}" required></textarea>
        <input name="dir" placeholder="${esc(t('ph.dir'))}" />
        ${writableField(ctx, key, false)}
        <button class="primary" type="submit">${esc(t('btn.dispatch'))}</button>
      </form>` : ''}
    ${log ? `<h3>${running ? esc(t('h.running')) : esc(t('h.lastOutput'))}</h3><pre class="log" ${running ? `data-log-for="${running.id}"` : ''}>${esc(log)}</pre>` : ''}`;
}

// ------------------------------------------------------------ 任务看板
function taskCard(ctx, task) {
  const st = taskStatus(task);
  const agent = AGENTS[task.agent];
  const open = ctx.view.openLog === task.id;
  const output = task.running ? tail(ctx.control.logs[task.id] ?? '', 1600) : tail(lastRun(task)?.output ?? '', 4000);
  const title = task.title || task.prompt.slice(0, 20) || t('task.untitled');
  return `<div class="task ${task.running ? 'running' : ''}">
    <div class="task-head">
      <span class="prio p-${esc(task.priority ?? 'normal')}">${esc(prioLabel(task.priority))}</span>
      <b title="${esc(task.title || task.prompt)}">${esc(title)}</b>
      <em style="--state:${st.color}">${esc(st.text)}</em>
    </div>
    <div class="task-body" title="${esc(task.prompt)}">${esc(task.prompt)}</div>
    <label class="task-assign"><select data-assign data-id="${task.id}" title="${esc(t('task.reassign'))}">${agentOptions(task.agent)}</select></label>
    <div class="task-row">
      ${
        task.running
          ? `<button class="mini" data-act="stop" data-id="${task.id}">${esc(t('btn.stop'))}</button>`
          : agent?.dispatch && !agent.off
            ? `<button class="mini primary" data-act="dispatch" data-id="${task.id}">${esc(t('btn.run'))}</button>`
            : ''
      }
      ${output ? `<button class="mini ghost" data-act="toggle-log" data-id="${task.id}" title="${esc(t('btn.output'))}">${open ? esc(t('btn.collapse')) : esc(t('btn.output'))}</button>` : ''}
      <button class="mini ghost" data-act="edit" data-id="${task.id}" title="${esc(t('btn.edit'))}">${esc(t('btn.edit'))}</button>
      <button class="mini ghost" data-act="up" data-id="${task.id}" title="↑">↑</button>
      <button class="mini ghost" data-act="down" data-id="${task.id}" title="↓">↓</button>
      <button class="mini ghost" data-act="delete" data-id="${task.id}" title="✕">✕</button>
    </div>
    ${(open || task.running) && output ? `<pre class="log" ${task.running ? `data-log-for="${task.id}"` : ''}>${esc(output)}</pre>` : ''}
  </div>`;
}

function tasksView(ctx) {
  const { tasks, available } = ctx.control;
  const editing = ctx.view.editing;
  const sorted = [...tasks].sort(
    (a, b) => RANK[a.priority ?? 'normal'] - RANK[b.priority ?? 'normal'] || (a.order ?? 0) - (b.order ?? 0),
  );
  return `${back()}<h2>${esc(t('tip.tasks'))}</h2>
    ${ctx.messages()}
    ${
      !available
        ? note(t('tasks.serverDown'))
        : editing
          ? taskForm(ctx, editing === 'new' ? {} : (tasks.find((tk) => tk.id === editing) ?? {}))
          : `<button class="wide" data-act="new">${esc(t('btn.newTask'))}</button>`
    }
    ${sorted.length ? sorted.map((tk) => taskCard(ctx, tk)).join('') : available ? `<p class="sub">${esc(t('tasks.none'))}</p>` : ''}`;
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
    else if (act === 'delete' && window.confirm(t('task.confirmDelete'))) A.remove(id);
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
