// AI 之家 —— 网页版
// 房子和机器人的模型、动作来自 Blender 导出的 glb。镜头、标签、面板在这里；
// 任务、打开 AI 的界面、派任务，都通过本机控制服务（server/server.mjs）完成。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { AGENTS, MACHINES, ROOMS } from '../shared/agents.mjs';
import { api, connectEvents } from './api.js';
import { renderPanel } from './panels.js';
import { t, getLang, setLang, tServer } from './i18n.js';
import './style.css';

const FPS = 24;
const SEGMENTS = { idle: [0, 72], typing: [72, 108], celebrate: [108, 144] }; // 帧范围，对应 Blender 里的 TAKE
const STATE = {
  typing: { color: '#2fbf8f', light: 2.2 },
  idle: { color: '#98a3b0', light: 0.5 },
  celebrate: { color: '#f5b301', light: 4 },
};
// 外墙朝向（Blender 坐标）→ 网页坐标里的外法线。完整房屋模式下，朝向镜头的外墙会变透明
const SIDE_NORMALS = { N: [0, 0, -1], S: [0, 0, 1], E: [1, 0, 0], W: [-1, 0, 0] };
const MODEL_DIR = `${import.meta.env.BASE_URL}models/`;
// 点了某台电脑之后镜头飞到哪（Blender 坐标）
const MACHINE_VIEWS = {
  mac: { target: [4.8, -0.73, 0.5], elev: 38, azim: 235, dist: 7.5 },
  think: { target: [6.92, -0.73, 0.5], elev: 38, azim: 235, dist: 7.5 },
  hp: { target: [1.22, 3.25, 0.5], elev: 52, azim: 248, dist: 6 },
};

const rand = (a, b) => a + Math.random() * (b - a);
const tail = (text, n) => (text.length > n ? `…（前面的省略）\n${text.slice(-n)}` : text);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const machineName = (m) => (getLang() === 'zh' ? m.name : m.nameEn ?? m.name);
const B = (x, y, z) => new THREE.Vector3(x, z, -y); // Blender 坐标（z 朝上）→ 网页坐标（y 朝上）
const orbitOffset = (elev, azim, dist) => {
  const e = (elev * Math.PI) / 180;
  const a = (azim * Math.PI) / 180;
  return B(dist * Math.cos(e) * Math.cos(a), dist * Math.cos(e) * Math.sin(a), dist * Math.sin(e));
};

const ui = {
  views: document.getElementById('views'),
  panel: document.getElementById('panel'),
  loading: document.getElementById('loading'),
  loadingText: document.getElementById('loading-text'),
  loadingBar: document.getElementById('loading-bar'),
  modeBtn: document.getElementById('mode-btn'),
  labelBtn: document.getElementById('label-btn'),
  tasksBtn: document.getElementById('tasks-btn'),
  roomSel: document.getElementById('room-sel'),
  langBtn: document.getElementById('lang-btn'),
  brand: document.getElementById('brand'),
};

function fail(err) {
  console.error(err);
  ui.loading.classList.remove('hide');
  ui.loadingText.textContent = `${t('app.errorPrefix')}${err?.message || err}`;
}
// ============================================================ 场景基础

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
app.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.className = 'labels';
app.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e6ece4');

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.12;
controls.minDistance = 3;
controls.maxDistance = 50;
controls.autoRotate = true; // 没人操作时慢慢自转
controls.autoRotateSpeed = 0.45;
renderer.domElement.addEventListener('pointerdown', () => (controls.autoRotate = false));

// 灯光：西南方高处一盏太阳光 + 半球环境光
const CENTER = B(6.4, -0.5, 0);
const sun = new THREE.DirectionalLight('#fff6e6', 2.4);
sun.position.copy(CENTER).add(orbitOffset(66, 235, 40));
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 10, far: 80 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.target.position.copy(CENTER);
scene.add(sun, sun.target, new THREE.HemisphereLight('#eaf2fb', '#cfd8c3', 1.25));

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(26, 72),
  new THREE.MeshStandardMaterial({ color: '#cbdebf', roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.copy(CENTER).setY(-0.36);
ground.receiveShadow = true;
scene.add(ground);

const world = new THREE.Group();
const labels = new THREE.Group();
world.add(labels);
scene.add(world);

const fadeJobs = []; // 完整房屋模式下需要变透明的外墙构件

// ============================================================ 标签、镜头、小物件

const labelObjs = [];
const machineTags = [];
const roomTags = [];
function addLabel(className, html, pos) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  const o = new CSS2DObject(el);
  o.position.copy(pos);
  labels.add(o);
  labelObjs.push(o);
  return o;
}
const anchorPos = (root, name) => root.getObjectByName(name)?.getWorldPosition(new THREE.Vector3());

let flight = null;
function flyTo(target, elev, azim, dist, duration = 1.3) {
  controls.autoRotate = false;
  flight = {
    t: 0,
    duration,
    fromP: camera.position.clone(),
    fromT: controls.target.clone(),
    toP: target.clone().add(orbitOffset(elev, azim, dist)),
    toT: target.clone(),
  };
}
function updateFlight(dt) {
  if (!flight) return;
  flight.t = Math.min(1, flight.t + dt / flight.duration);
  const k = flight.t * flight.t * (3 - 2 * flight.t);
  camera.position.lerpVectors(flight.fromP, flight.toP, k);
  controls.target.lerpVectors(flight.fromT, flight.toT, k);
  if (flight.t >= 1) flight = null;
}

// 选中的机器人脚下的圈
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.3, 0.37, 48),
  new THREE.MeshBasicMaterial({ color: '#2f6bff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
);
ring.rotation.x = -Math.PI / 2;
ring.visible = false;
world.add(ring);

// ============================================================ 机器人：状态机 + 动作切换

const agents = [];
const agentByKey = {};

function sliceTracks(source, f0, f1, match) {
  // 从整条时间线里截取一段（帧范围），只留 match 认可的轨道
  const t0 = f0 / FPS;
  const tracks = [];
  for (const tr of source) {
    if (!match(tr.name)) continue;
    const t = tr.clone();
    t.trim(t0 - 1e-4, f1 / FPS + 1e-4);
    t.shift(-t0);
    tracks.push(t);
  }
  return tracks;
}

class Agent {
  constructor(root, mixer, source) {
    this.key = root.name.slice(4);
    this.cfg = AGENTS[this.key] ?? { name: this.key, machine: root.userData.machine, color: root.userData.theme, open: null };
    this.root = root;
    this.done = 0;
    this.busy = false;
    // 本机的 AI 状态跟着真实任务走；家里电脑上的还没接通道，只能演示
    this.mode = MACHINES[this.cfg.machine]?.local ? 'real' : 'sim';
    this.tip = root.getObjectByName(`${this.key}_Tip`)?.material;
    // 只认自己名下的轨道：按下划线前的整段精确比较，不然 mac1 会撞上 mac10
    const isMine = (n) => n.startsWith(`Bot_${this.key}.`) || (n.includes('_') && n.slice(0, n.indexOf('_')) === this.key);
    this.actions = {};
    for (const [state, [f0, f1]] of Object.entries(SEGMENTS)) {
      this.actions[state] = mixer.clipAction(
        new THREE.AnimationClip(`${this.key}_${state}`, (f1 - f0) / FPS, sliceTracks(source, f0, f1, isMine)),
      );
    }
    this.tag = addLabel('bot-tag', '', anchorPos(root, `Tag_${this.key}`));
    this.tag.element.style.setProperty('--theme', this.cfg.color);
    // 名牌抬到头顶上方，相邻的两个高低错开，免得互相遮挡
    this.tag.element.style.marginTop = Number(/\d+$/.exec(this.key)?.[0]) % 2 ? '-70px' : '-38px';
    this.setState(this.mode === 'real' ? 'idle' : 'typing', this.mode === 'real' ? Infinity : rand(2, 9));
  }

  setState(next, duration) {
    const prev = this.action;
    this.action = this.actions[next];
    this.action.enabled = true;
    this.action.setLoop(THREE.LoopRepeat, Infinity);
    if (prev && prev !== this.action) {
      prev.fadeOut(0.25);
      this.action.reset().fadeIn(0.25).play();
    } else {
      this.action.play();
    }
    this.state = next;
    this.timer = duration;
    dash.dirty = true;
    if (this.tip) {
      this.tip.emissive.set(STATE[next].color);
      this.tip.emissiveIntensity = STATE[next].light;
    }
    const el = this.tag.element;
    el.style.setProperty('--state', STATE[next].color);
    el.innerHTML = `<i></i><span>${this.cfg.name}</span>`;
  }

  /** 有任务在跑 → 执行中；任务结束 → 按结果庆祝或回到空闲 */
  setBusy(busy) {
    if (busy === this.busy) return;
    this.busy = busy;
    if (busy) this.setState('typing', Infinity);
    else this.finish(this.lastResult === 'done');
  }

  finish(ok) {
    if (!ok) return this.setState('idle', Infinity);
    this.done++;
    this.setState('celebrate', 2.4);
    spawnGift(this.root);
  }

  update(dt) {
    if (this.mode === 'real') {
      if (this.state === 'celebrate' && (this.timer -= dt) <= 0) this.setState('idle', Infinity);
      return;
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    const r = Math.random();
    if (this.state === 'celebrate') this.setState('typing', rand(5, 11));
    else if (this.state === 'idle') this.setState('typing', rand(4, 10));
    else if (r < 0.62) this.finish(true); // 演示：隔一会儿假装完成一项
    else this.setState('idle', rand(2, 4.5));
  }
}

const statusOf = (key) => {
  const a = agentByKey[key];
  if (!a) return { text: t('status.idle'), color: STATE.idle.color };
  if (a.cfg.off) return { text: t('status.unavailable'), color: '#c07070' };
  const s = STATE[a.state];
  const text = t(`status.${a.state}`);
  return a.mode === 'real' || a.state !== 'typing' ? { ...s, text } : { ...s, text: t('status.demo') };
};
const doneOf = (key) => agentByKey[key]?.done ?? 0;

// ---------- 飞向大屏的“成果”
const gifts = [];
const giftGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
const giftMat = new THREE.MeshStandardMaterial({ color: '#ffd84d', emissive: '#ffc400', emissiveIntensity: 1.4, roughness: 0.4 });

function spawnGift(root) {
  const from = root.getWorldPosition(new THREE.Vector3());
  from.y += 0.95;
  const ctrl = from.clone().lerp(dash.center, 0.5);
  ctrl.y += 1.4;
  const mesh = new THREE.Mesh(giftGeo, giftMat);
  world.add(mesh);
  gifts.push({ mesh, from, ctrl, t: 0 });
}

function updateGifts(dt) {
  for (let i = gifts.length - 1; i >= 0; i--) {
    const g = gifts[i];
    g.t = Math.min(1, g.t + dt / 1.4);
    const t = g.t;
    const u = 1 - t;
    g.mesh.position.set(0, 0, 0).addScaledVector(g.from, u * u).addScaledVector(g.ctrl, 2 * u * t).addScaledVector(dash.center, t * t);
    g.mesh.scale.setScalar(Math.max(0.001, Math.min(1, t * 6, (1 - t) * 6)));
    g.mesh.rotation.set(t * 5, t * 3, 0);
    if (t >= 1) {
      world.remove(g.mesh);
      gifts.splice(i, 1);
      dash.flash = 1;
    }
  }
}

// ---------- 总览大屏：用画布当贴图，内容是各个 AI 的实时状态
const dash = { canvas: document.createElement('canvas'), flash: 0, dirty: true, center: new THREE.Vector3(), plane: null };
dash.canvas.width = 1024;
dash.canvas.height = 320;
const dctx = dash.canvas.getContext('2d');
const dashTex = new THREE.CanvasTexture(dash.canvas);
dashTex.colorSpace = THREE.SRGBColorSpace;

function buildDashboard(house) {
  const screen = house.getObjectByName('liv_screen');
  const size = new THREE.Box3().setFromObject(screen).getSize(new THREE.Vector3());
  dash.plane = new THREE.Mesh(
    new THREE.PlaneGeometry(size.z, size.y),
    new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false }),
  );
  dash.center.copy(screen.getWorldPosition(new THREE.Vector3()));
  dash.plane.position.copy(dash.center);
  dash.plane.rotation.y = -Math.PI / 2; // 屏幕朝西
  dash.center.x -= 0.12;
  world.add(dash.plane);
}

function drawDashboard() {
  const g = dctx;
  const W = dash.canvas.width;
  const font = '"Microsoft YaHei", system-ui, sans-serif';
  g.fillStyle = '#0d1726';
  g.fillRect(0, 0, W, dash.canvas.height);
  g.fillStyle = '#e8f1ff';
  g.font = `700 28px ${font}`;
  g.fillText(t('dash.title'), 26, 42);
  g.font = `500 17px ${font}`;
  g.fillStyle = '#8fb3d9';
  g.textAlign = 'right';
  const busy = agents.filter((a) => a.busy).length;
  const total = agents.reduce((s, a) => s + a.done, 0);
  g.fillText(t('dash.busy', { n: busy, m: total }), W - 26, 40);
  g.textAlign = 'left';
  // 左边一列是客厅两台电脑，右边一列是书房的台式机
  const columns = [
    ['mac', 'think'].flatMap((m) => Object.entries(AGENTS).filter(([, a]) => a.machine === m)),
    Object.entries(AGENTS).filter(([, a]) => a.machine === 'hp'),
  ];
  const colWidth = (W - 78) / 2;
  columns.forEach((list, c) => {
    list.forEach(([key, cfg], i) => {
      const x = 26 + c * (colWidth + 26);
      const y = 78 + i * 29;
      const st = statusOf(key);
      g.fillStyle = cfg.color;
      g.beginPath();
      g.arc(x + 6, y - 6, 6, 0, Math.PI * 2);
      g.fill();
      g.font = `500 18px ${font}`;
      g.fillStyle = '#dbe7f5';
      g.fillText(cfg.name, x + 20, y);
      g.fillStyle = st.color;
      g.textAlign = 'right';
      g.fillText(agentByKey[key]?.mode === 'real' ? `${st.text} · ${doneOf(key)}` : `${st.text}${t('dash.demoTag')}`, x + colWidth, y);
      g.textAlign = 'left';
    });
  });
  if (dash.flash > 0) {
    g.fillStyle = `rgba(255, 216, 77, ${dash.flash * 0.4})`;
    g.fillRect(0, 0, W, dash.canvas.height);
  }
  dashTex.needsUpdate = true;
}

function updateDashboard(dt) {
  const flash = dash.flash;
  dash.flash = Math.max(0, dash.flash - dt * 2.2);
  if (dash.dirty || flash !== dash.flash) {
    dash.dirty = false;
    drawDashboard();
  }
}

// ============================================================ 完整房屋模式：朝向镜头的外墙变透明

let houseFullRef = null;
let houseCutRef = null;
let botsRootRef = null;
let snapWalls = false; // 外墙透明度不渐变、直接到位
const computerParts = new Map(); // 房屋模型 → 标了「电脑」的构件

function setMode(full) {
  houseFullRef.visible = full;
  houseCutRef.visible = !full;
  snapWalls = true;
  ui.modeBtn.classList.toggle('on', full); // 图标按钮：状态用高亮表示，不写字
}

function updateWalls(dt) {
  if (!houseFullRef?.visible) return;
  const dir = camera.position.clone().sub(controls.target).setY(0).normalize();
  const k = snapWalls ? 1 : Math.min(1, dt * 7);
  snapWalls = false;
  for (const j of fadeJobs) {
    const goal = j.normal.dot(dir) > 0.2 ? 0.1 : 1;
    j.opacity += (goal - j.opacity) * k;
    j.mat.opacity = j.base * j.opacity;
    j.mat.transparent = j.glass || j.opacity < 0.999;
    j.mat.depthWrite = !j.glass && j.opacity > 0.95;
  }
}

// ============================================================ 面板和控制动作

const control = { available: false, connected: false, tasks: [], logs: {}, runningIds: new Set(), info: '', error: '' };
const view = { panel: 'overview', selected: null, computer: null, editing: null, openLog: null };
let panelDirty = true;
const markPanel = () => (panelDirty = true);

function select(agent) {
  for (const a of agents) a.tag.element.classList.toggle('selected', a === agent);
  ring.visible = !!agent;
  if (agent) ring.position.copy(agent.root.getWorldPosition(new THREE.Vector3())).setY(0.03);
  const key = agent?.key ?? null;
  if (view.selected !== key) {
    view.selected = key;
    markPanel();
  }
}

/** 服务送来的任务状态：更新面板，并让本机 AI 的动作跟上真实任务 */
function applyControl(data) {
  control.tasks = data.tasks ?? [];
  if (data.logs) control.logs = data.logs;
  const running = new Set(control.tasks.filter((t) => t.running).map((t) => t.id));
  for (const id of control.runningIds) {
    if (running.has(id)) continue;
    const task = control.tasks.find((t) => t.id === id);
    if (agentByKey[task?.agent]) agentByKey[task.agent].lastResult = task.history?.[0]?.status;
  }
  control.runningIds = running;
  for (const a of agents) a.setBusy(control.tasks.some((t) => t.running && t.agent === a.key));
  markPanel();
}

async function guard(fn, message = () => '') {
  control.error = control.info = '';
  try {
    const result = await fn();
    control.info = message(result);
    api.state().then(applyControl).catch(() => {});
  } catch (err) {
    control.error = err.message;
  }
  markPanel();
}

const actions = {
  showOverview() {
    Object.assign(view, { panel: 'overview', selected: null, computer: null });
    select(null);
    markPanel();
  },
  showComputer(key) {
    Object.assign(view, { panel: 'computer', computer: key, selected: null });
    select(null);
    markPanel();
    const v = MACHINE_VIEWS[key];
    if (v) flyTo(B(...v.target), v.elev, v.azim, v.dist);
  },
  showAgent(key) {
    const a = agentByKey[key];
    if (!a) return;
    Object.assign(view, { panel: 'agent', selected: key, computer: null });
    select(a);
    markPanel();
    flyTo(a.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.5, 0)), 26, 250, 4.2);
  },
  showTasks() {
    Object.assign(view, { panel: 'tasks', selected: null, computer: null });
    select(null);
    markPanel();
  },
  edit(mode) {
    view.editing = mode;
    markPanel();
  },
  toggleLog(id) {
    view.openLog = view.openLog === id ? null : id;
    markPanel();
  },
  open: (key) => guard(() => api.open(key), (r) => r.message),
  dispatch: (id) => guard(() => api.dispatch(id), () => t('msg.dispatched')),
  stop: (id) => guard(() => api.stop(id), () => t('msg.stopped')),
  move: (id, dir) => guard(() => api.moveTask(id, dir)),
  remove: (id) => guard(() => api.deleteTask(id)),
  save: (task) => guard(() => api.saveTask(task).then(() => (view.editing = null))),
  async assign(id, agent) {
    const tk = control.tasks.find((x) => x.id === id);
    if (tk) await guard(() => api.saveTask({ id, title: tk.title, prompt: tk.prompt, agent, priority: tk.priority, dir: tk.dir, writable: tk.writable }));
  },
  quickDispatch: (key, task) =>
    guard(() => api.saveTask({ ...task, agent: key }).then((r) => api.dispatch(r.task.id)), () => t('msg.dispatched')),
};

const panelCtx = () => ({
  view,
  control,
  agents,
  statusOf,
  doneOf,
  actions,
  messages: () => {
    const wrap = (cls, text) => `<p class="note ${cls}">${esc(tServer(text))}</p>`;
    return (control.error ? wrap('bad', control.error) : '') + (control.info ? wrap('ok', control.info) : '');
  },
});

function typingInPanel() {
  const el = document.activeElement;
  return !!el && ui.panel.contains(el) && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'hidden'].includes(el.type)));
}

// 正在执行的输出只更新日志那块文字，不重新生成整个面板
function patchLogs() {
  for (const pre of ui.panel.querySelectorAll('pre[data-log-for]')) pre.textContent = tail(control.logs[pre.dataset.logFor] ?? '', 1600);
}

// ============================================================ 视角按钮、点击拾取、开关

let viewIndex = {}; // 视角 id → 定义（切语言时重写按钮文字用）

function buildViews(roomTargets) {
  // 常用的三处直接放按钮，其余房间收进下拉框。labelKey 存 i18n 的 key，切语言时现取现译
  const quick = [
    { id: 'overview', labelKey: 'view.overview', target: B(6.4, -0.5, 0.4), elev: 50, azim: 225, dist: 20.5 },
    { id: 'ai', labelKey: 'view.aiZone', target: B(6.05, -0.75, 0.55), elev: 38, azim: 235, dist: 9.5 },
    { id: 'study', labelKey: 'room.study', target: roomTargets.study, elev: 55, azim: 228, dist: 7 },
  ];
  const rooms = ROOMS.filter((key) => key !== 'study' && roomTargets[key]).map((key) => ({
    id: key,
    labelKey: `room.${key}`,
    target: roomTargets[key],
    elev: 55,
    azim: 228,
    dist: 7,
  }));
  for (const v of quick) {
    const b = document.createElement('button');
    b.textContent = t(v.labelKey);
    b.dataset.id = v.id;
    b.addEventListener('click', () => gotoView(v));
    ui.views.append(b);
  }
  for (const v of rooms) {
    const o = document.createElement('option');
    o.value = v.id;
    o.textContent = t(v.labelKey);
    ui.roomSel.append(o);
  }
  ui.roomSel.addEventListener('change', () => {
    const v = rooms.find((x) => x.id === ui.roomSel.value);
    if (!v) return;
    gotoView(v);
    ui.roomSel.value = '';
  });
  viewIndex = Object.fromEntries([...quick, ...rooms].map((v) => [v.id, v]));
  return [...quick, ...rooms];
}

function gotoView(v) {
  actions.showOverview();
  flyTo(v.target, v.elev, v.azim, v.dist);
  for (const x of ui.views.querySelectorAll('button')) x.classList.toggle('on', x.dataset.id === v.id);
}

const raycaster = new THREE.Raycaster();
/** 屏幕上这一点点到了什么：机器人、标成电脑的家具，或者大屏 */
function pick(x, y) {
  raycaster.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  const house = houseFullRef?.visible ? houseFullRef : houseCutRef;
  let o = raycaster.intersectObjects([...botsRootRef.children, ...(computerParts.get(house) ?? []), dash.plane], true)[0]?.object;
  while (o && !o.userData.agent && !o.userData.computer && o !== dash.plane) o = o.parent;
  if (!o) return null;
  if (o === dash.plane) return { kind: 'tasks' };
  return o.userData.agent ? { kind: 'agent', key: o.name.slice(4) } : { kind: 'computer', key: o.userData.computer };
}

function setupPicking() {
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!e.buttons) renderer.domElement.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : '';
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.kind === 'agent') actions.showAgent(hit.key);
    else if (hit.kind === 'computer') actions.showComputer(hit.key);
    else actions.showTasks();
  });
}

function setupSwitches(houseFull, houseCut) {
  houseFullRef = houseFull;
  houseCutRef = houseCut;
  ui.modeBtn.addEventListener('click', () => setMode(!houseFull.visible));
  ui.labelBtn.addEventListener('click', () => {
    labelsOn = !labelsOn;
    ui.labelBtn.classList.toggle('on', labelsOn);
    updateLabels();
  });
  ui.tasksBtn.addEventListener('click', () => actions.showTasks());
  ui.langBtn.addEventListener('click', () => {
    setLang(getLang() === 'en' ? 'zh' : 'en');
    applyLang();
  });
}

/** 切语言后把所有静态文字重写一遍（面板由 markPanel 重新渲染，大屏由 dash.dirty 重画） */
function applyLang() {
  document.documentElement.lang = getLang();
  document.title = t('app.title');
  if (ui.brand) ui.brand.textContent = t('app.title');
  ui.langBtn.textContent = t('app.langName');
  ui.modeBtn.title = t('tip.mode');
  ui.labelBtn.title = t('tip.labels');
  ui.tasksBtn.title = t('tip.tasks');
  ui.langBtn.title = t('tip.lang');
  if (ui.roomSel.options[0]) ui.roomSel.options[0].textContent = t('view.rooms');
  for (const b of ui.views.querySelectorAll('button')) {
    const v = viewIndex[b.dataset.id];
    if (v) b.textContent = t(v.labelKey);
  }
  for (const o of ui.roomSel.options) {
    const v = viewIndex[o.value];
    if (v) o.textContent = t(v.labelKey);
  }
  for (const mt of machineTags) mt.element.textContent = t(`machine.${mt.userData.computer}`);
  for (const rt of roomTags) rt.element.textContent = t(`room.${rt.userData.roomKey}`);
  dash.dirty = true;
  markPanel();
}

let labelsOn = true;
// 标签离远了会挤成一团：按镜头远近决定哪些显示
function updateLabels() {
  const dist = camera.position.distanceTo(controls.target);
  for (const a of agents) a.tag.visible = labelsOn && dist < 15;
  for (const o of machineTags) o.visible = labelsOn && dist < 23;
  for (const o of roomTags) o.visible = labelsOn;
  ui.tasksBtn.classList.toggle('on', view.panel === 'tasks');
}
// ============================================================ 主流程

async function main() {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, loaded, total) => (ui.loadingBar.style.width = `${(loaded / total) * 100}%`);
  const loader = new GLTFLoader(manager);
  const load = (name) => new Promise((resolve, reject) => loader.load(MODEL_DIR + name, resolve, undefined, reject));
  const [full, cut, bots] = await Promise.all(['house-full.glb', 'house-cut.glb', 'bots.glb'].map(load));

  for (const house of [cut.scene, full.scene]) {
    const parts = [];
    house.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.userData.role === 'dashboard') o.visible = false; // 大屏由网页自己画（见上方画布贴图）
      else if (o.userData.computer) parts.push(o);
      else if (full.scene === house && SIDE_NORMALS[o.userData.side]) {
        o.material = o.material.clone(); // 每个构件单独一份材质，才能各自变透明
        fadeJobs.push({
          mat: o.material,
          normal: new THREE.Vector3(...SIDE_NORMALS[o.userData.side]),
          base: o.material.opacity,
          glass: o.material.transparent,
          opacity: 1,
        });
      }
    });
    computerParts.set(house, parts);
  }
  const botsRoot = bots.scene;
  botsRoot.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  world.add(cut.scene, full.scene, botsRoot);
  full.scene.visible = false;
  botsRootRef = botsRoot;
  scene.updateMatrixWorld(true);

  buildDashboard(cut.scene);
  const mixer = new THREE.AnimationMixer(botsRoot);
  const source = bots.animations.flatMap((a) => a.tracks); // 每个机器人部件各一段，合在一起才是完整的时间线
  botsRoot.traverse((o) => {
    if (!o.userData.agent) return;
    const agent = new Agent(o, mixer, source);
    agents.push(agent);
    agentByKey[agent.key] = agent;
  });
  botsRoot.traverse((o) => {
    if (o.userData.kind !== 'machine') return;
    const machineKey = o.name.slice(4);
    const tag = addLabel('machine-tag', t(`machine.${machineKey}`), o.getWorldPosition(new THREE.Vector3()));
    tag.userData.computer = machineKey;
    tag.element.addEventListener('click', () => actions.showComputer(tag.userData.computer));
    machineTags.push(tag);
  });
  const roomTargets = {};
  const roomLabels = {};
  cut.scene.traverse((o) => {
    if (o.userData.label && o.name.startsWith('Room_')) {
      const key = o.name.slice(5);
      roomTargets[key] = o.getWorldPosition(new THREE.Vector3());
      roomLabels[key] = o.userData.label;
      if (ROOMS.includes(key)) {
        const tag = addLabel('room-label', t(`room.${key}`), roomTargets[key]);
        tag.userData.roomKey = key;
        roomTags.push(tag);
      }
    }
  });

  const views = buildViews(roomTargets);
  applyLang();
  setupPicking();
  setupSwitches(full.scene, cut.scene);

  const params = new URLSearchParams(location.hash.slice(1));
  // 网址里带 lang=zh/en 可以临时强制语言（优先于 localStorage）
  if (params.get('lang')) {
    setLang(params.get('lang'));
    applyLang();
  }

  // 控制服务在不在：在就接管任务和本机 AI 的状态，不在就只浏览
  control.available = await api.ping();
  if (control.available) {
    applyControl(await api.state());
    // &nostream 只拿一次状态、不订阅推送：给自动化截图用（一直开着的连接会让无头浏览器等不到头）
    if (!params.has('nostream')) {
      connectEvents(
        (msg) => {
          if (msg.type !== 'log') return applyControl(msg);
          control.logs[msg.taskId] = msg.output;
          patchLogs();
        },
        (ok) => (control.connected = ok),
      );
    }
  }

  // 开场：从远处飞到全景。网址里直接指定了视角、电脑或机器人时不做飞行动画，直接到位
  const start = views.find((v) => v.id === params.get('view')) ?? views[0];
  const instant = ['view', 'computer', 'select'].some((k) => params.has(k));
  if (params.get('mode') === 'full') setMode(true);
  if (params.get('computer')) actions.showComputer(params.get('computer'));
  else if (params.get('select')) actions.showAgent(params.get('select'));
  else if (params.get('panel') === 'tasks') actions.showTasks();
  // 调试用：&state=celebrate 让所有机器人进入某个状态，&t=0.5 把动作拨到第几秒
  const forced = params.get('state');
  if (STATE[forced]) for (const a of agents) a.setState(forced, 1e9);
  mixer.update(Number(params.get('t')) || 0);
  flight = null;

  const machine = MACHINE_VIEWS[view.computer];
  const target = view.selected
    ? agentByKey[view.selected].root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.5, 0))
    : machine
      ? B(...machine.target)
      : start.target;
  const angles = view.selected ? [26, 250, 4.2] : machine ? [machine.elev, machine.azim, machine.dist] : instant ? [start.elev, start.azim, start.dist] : [64, 196, 44];
  camera.position.copy(target).add(orbitOffset(...angles));
  controls.target.copy(target);
  if (instant) controls.autoRotate = false;
  else flyTo(start.target, start.elev, start.azim, start.dist, 2.2);
  for (const x of ui.views.querySelectorAll('button')) x.classList.toggle('on', x.dataset.id === start.id);
  ui.loading.style.transition = instant ? 'none' : '';
  ui.loading.classList.add('hide');

  let last = performance.now();
  const tick = (now) => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    updateFlight(dt);
    controls.update();
    mixer.update(dt);
    for (const a of agents) a.update(dt);
    updateGifts(dt);
    updateWalls(dt);
    updateDashboard(dt);
    updateLabels();
    if (panelDirty && !typingInPanel()) {
      panelDirty = false;
      renderPanel(ui.panel, panelCtx());
    }
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };
  requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

main().catch(fail);
window.addEventListener('error', (e) => fail(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => fail(e.reason));
