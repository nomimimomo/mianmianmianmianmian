// Adapted from user-provided screenshot masking helper V1.8.
export function createMaskHelper(env){
const {window,document,localStorage,SillyTavern,TavernHelper,$,_,toastr,navigator,console,confirm,eventOn,tavern_events,MutationObserver,ResizeObserver,setTimeout,setInterval,clearTimeout,clearInterval}=env;
// 截图打码助手 v1.0
// 用于 SillyTavern 截图 repo 时打码 user/char 名字、自定义关键词
console.log('[截图打码] v1.8 启动');

const TOP = window.top;
const TOP_DOC = TOP.document;
const LS_KEY = 'mask_helper_config';

const ST_DATA_KEY = 'mask_helper_manual_data';
const MANUAL_BACKUP_KEY = 'mask_helper_manual_backup_v18';
const manualIO = {
  ready: false, busy: false, dirty: false, base: [], last: '',
  core: null, userEdited:false, timer: null, notified: '', disposed: false, startedAt: Date.now(),
};
const copyManual = value => JSON.parse(JSON.stringify(value));
function validManual(value) {
  return Array.isArray(value) && value.every(x => x && typeof x.word === 'string'
    && typeof x.on === 'boolean' && typeof x.style === 'string' && typeof x.custom === 'string');
}
function manualNotice(message) {
  console.warn('[截图打码] ' + message);
  if (manualIO.notified === message) return;
  manualIO.notified = message;
  env.status(message);
  if(!manualIO.userEdited)return;
  if (TOP.toastr?.warning) TOP.toastr.warning(message, '手动映射保存');
  else TOP.alert(message);
}
function loadConfig() {
  const def = defaultConfig();
  let cfg;
  try { cfg = JSON.parse(TOP.localStorage.getItem(LS_KEY) || 'null'); }
  catch (e) { console.warn('[截图打码] 本机配置读取失败', e); }
  const merged = cfg ? Object.assign(def, cfg, {
    auto: Object.assign(def.auto, cfg.auto || {}),
  }) : def;
  if (!validManual(merged.manual)) merged.manual = [];
  return merged;
}
function backupManual() {
  try {
    TOP.localStorage.setItem(MANUAL_BACKUP_KEY, JSON.stringify({
      manual: S.config.manual, base: manualIO.base, pending: manualIO.dirty,
    }));
  } catch (e) { manualNotice('本机备份失败；请等酒馆保存完成后再刷新。'); }
}
function refreshManualUI() {
  renderAutoRows(); renderManualList(); reapply();
}
// 只合并本机实际改动；启动前编辑不会删除后端尚未读取的词。
function mergeManual(remote, base, local) {
  const result = copyManual(remote);
  for (const old of base) {
    if (!local.some(x => x.word === old.word)) {
      const index = result.findIndex(x => x.word === old.word);
      if (index >= 0) result.splice(index, 1);
    }
  }
  for (const item of local) {
    const old = base.find(x => x.word === item.word);
    if (!old || JSON.stringify(old) !== JSON.stringify(item)) {
      const index = result.findIndex(x => x.word === item.word);
      if (index >= 0) result[index] = copyManual(item);
      else result.push(copyManual(item));
    }
  }
  return result;
}
async function getManualContext(){const ctx=TOP.SillyTavern?.getContext?.();if(!env.ready()||!ctx?.extensionSettings)return null;return ctx;}
async function readManualBackend(ctx,verify=false) {
  if(!verify){const entry=ctx.extensionSettings[ST_DATA_KEY];if(entry!==undefined&&!validManual(entry?.manual))throw Error('酒馆映射格式异常，未覆盖现有数据');return entry;}

  const controller = new TOP.AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await TOP.fetch(new URL('api/settings/get', TOP.document.baseURI).href, {
      method: 'POST', headers: ctx.getRequestHeaders(), body: '{}',
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('读取酒馆设置失败：HTTP ' + response.status);
    const data = await response.json();
    const settings = typeof data.settings === 'string' ? JSON.parse(data.settings) : data.settings;
    if (!settings || typeof settings !== 'object') throw new Error('酒馆设置响应格式错误');
    const entry = settings.extension_settings?.[ST_DATA_KEY];
    if (entry !== undefined && !validManual(entry?.manual)) throw new Error('酒馆映射格式异常，未覆盖现有数据');
    return entry;
  } finally { clearTimeout(timer); }
}
function retryManual(ms = 5000) {
  clearTimeout(manualIO.timer);
  if (!manualIO.disposed) manualIO.timer = setTimeout(() => { void syncManual(); }, ms);
}
async function syncManual() {
  if (manualIO.busy || manualIO.disposed) return;
  manualIO.busy = true;
  try {
    const ctx = await getManualContext();
    if (!ctx) {
      if (Date.now() - manualIO.startedAt > 15000) manualNotice('正在等待酒馆用户设置加载，映射已保留，尚未写入后端。');
      retryManual(1000); return;
    }
    const entry = await readManualBackend(ctx);
    const remote = entry?.manual || [];
    const local = copyManual(S.config.manual);
    let target;
    if (!manualIO.ready) {
      target = manualIO.dirty ? mergeManual(remote, manualIO.base, local) : copyManual(remote);
      // V1.6/V1.7 的残存本机名单只在旧版后端尚无有效名单时迁移。
      if (!manualIO.dirty && !remote.length && entry?.schemaVersion !== 18 && local.length) target = local;
      manualIO.ready = true;
    } else {
      target = manualIO.dirty ? mergeManual(remote, manualIO.base, local) : copyManual(remote);
    }
    manualIO.base = copyManual(remote);
    S.config.manual = target;
    manualIO.last = JSON.stringify(target);
    manualIO.dirty = JSON.stringify(target) !== JSON.stringify(remote);
    ctx.extensionSettings[ST_DATA_KEY] = { ...(entry || {}), manual: copyManual(target), schemaVersion: 18 };
    refreshManualUI();
    backupManual();
    if (!manualIO.dirty) return;
    const snapshot = copyManual(target);
    // 用酒馆原生保存器，保留其他用户设置；不能把调度保存当作成功落盘。
    ctx.saveSettingsDebounced();
    let verified = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 750));
      const saved = await readManualBackend(ctx,true);
      if (JSON.stringify(saved?.manual) === JSON.stringify(snapshot) && saved?.schemaVersion === 18) {
        verified = true; break;
      }
    }
    if (!verified) throw new Error('后端未确认保存');
    manualIO.base = snapshot;
    manualIO.dirty = JSON.stringify(S.config.manual) !== JSON.stringify(snapshot);
    backupManual();
    manualIO.notified = '';
    if(!manualIO.dirty){env.status('已保存');manualIO.userEdited=false;}
    if (manualIO.dirty) retryManual(100);
  } catch (e) {
    console.error('[截图打码] 手动映射持久化失败', e);
    manualNotice('手动映射尚未保存到酒馆，现有映射已保留，将自动重试。请等保存完成后再关闭页面。');
    backupManual();
    retryManual();
  } finally { manualIO.busy = false; }
}
function saveManualToST() {
  const serialized = JSON.stringify(S.config.manual);
  if (serialized !== manualIO.last) {
    manualIO.last = serialized;
    manualIO.userEdited=true;manualIO.notified='';
    manualIO.dirty = true;
    backupManual();
    retryManual(100);
  }
}
function saveConfig() {
  try {
    // 保留恢复副本；跨设备读取仍以后端为准。
    TOP.localStorage.setItem(LS_KEY, JSON.stringify(S.config));
  } catch (e) { console.warn('[截图打码] UI 偏好保存失败', e); }
  saveManualToST();
}
function startManualPersistence() {
  manualIO.base = copyManual(S.config.manual);
  try {
    const backup = JSON.parse(TOP.localStorage.getItem(MANUAL_BACKUP_KEY) || 'null');
    if (backup && validManual(backup.manual) && validManual(backup.base)) {
      S.config.manual = copyManual(backup.manual);
      manualIO.base = copyManual(backup.base);
      manualIO.dirty = backup.pending === true;
    }
  } catch (e) { console.warn('[截图打码] 备份读取失败', e); }
  manualIO.last = JSON.stringify(S.config.manual);
  refreshManualUI();
  void syncManual();
  const onFocus = () => { void syncManual(); };
  const onVisibility = () => { if (!TOP_DOC.hidden) onFocus(); };
  const onUnload = event => {
    if (!manualIO.dirty) return;
    backupManual(); event.preventDefault(); event.returnValue = '';
  };
  TOP.addEventListener('focus', onFocus);
  TOP.addEventListener('online', onFocus);
  TOP_DOC.addEventListener('visibilitychange', onVisibility);
  TOP.addEventListener('beforeunload', onUnload);
  window.addEventListener('pagehide', () => {
    manualIO.disposed = true; clearTimeout(manualIO.timer);
    TOP.removeEventListener('focus', onFocus);
    TOP.removeEventListener('online', onFocus);
    TOP_DOC.removeEventListener('visibilitychange', onVisibility);
    TOP.removeEventListener('beforeunload', onUnload);
  }, { once: true });
}


if (!window._awmMaskS) {
  window._awmMaskS = {
    config: loadConfig(),
    masking: false,
    autoNames: { user: '', char: '' },
  };
}
const S = window._awmMaskS;
S.config.bubbleSize = Math.max(32, Math.min(72, Number(S.config.bubbleSize) || 42));
const BUBBLE_IMAGE = env.icons[0];
const BUBBLE_IMAGE_MASKING = env.icons[1];

// ──────────────── 配置 ────────────────
function defaultConfig() {
  return {
    posX: null, posY: null,
    theme: 'dark',
    hidden: true,
    bubbleSize: 42,
    // 自动检测名字：是否打码、用什么样式
    auto: {
      user: { on: true, style: 'blur', custom: '' },
      char: { on: true, style: 'blur', custom: '' },
    },
    // 手动添加的名字/关键词
    manual: [],  // [{ word, on, style, custom }]
    // 默认样式
    defaultStyle: 'blur',
    defaultCustom: '🌸',
  };
}
// ──────────────── 图标 ────────────────
const ICONS = {
  mask: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><path d="M2 12s3-7 10-7" stroke-dasharray="2 2"/><line x1="4" y1="20" x2="20" y2="4"/></svg>',
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  trash: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>',
  plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  sun: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/><line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/></svg>',
  moon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
};

// 打码样式枚举
const MASK_STYLES = [
  { id: 'blur',   name: '🌫️ 模糊' },
  { id: 'black',  name: '⬛ 涂黑' },
  { id: 'mosaic', name: '🟪 马赛克' },
  { id: 'text',   name: '🅰️ 文字' },
  { id: 'emoji',  name: '😀 Emoji' },
];

// ──────────────── 工具 ────────────────
function g(id) { return TOP_DOC.getElementById(id); }
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function escRegex(s){return String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}

// 获取当前 user / char 名
// 参考"工具-一键打码"脚本的方式：直接读 SillyTavern.name1/name2 + TavernHelper.getCharData
function refreshAutoNames() {
  let user = '', char = '';

  // USER 名
  try {
    if (typeof TOP.SillyTavern?.name1 === 'string') user = TOP.SillyTavern.name1.trim();
  } catch(e) {}
  if (!user) {
    try {
      const ctx = TOP.SillyTavern?.getContext?.();
      if (ctx?.name1) user = String(ctx.name1).trim();
    } catch(e) {}
  }

  // CHAR 名
  try {
    const TH = TOP.TavernHelper;
    if (TH?.getCharData) {
      const cd = TH.getCharData('current');
      if (cd?.name) char = String(cd.name).trim();
    }
  } catch(e) {}
  if (!char) {
    try {
      if (typeof TOP.SillyTavern?.name2 === 'string') char = TOP.SillyTavern.name2.trim();
    } catch(e) {}
  }

  S.autoNames.user = user;
  S.autoNames.char = char;
}

// 拼出当前所有要打码的目标
function collectLegacyTargets() {
  refreshAutoNames();
  const remembered = S.config.manual || [];
  const list = [];
  // 保存过的词优先沿用自己的开关、样式和替换内容，跨聊天有效。
  ['user', 'char'].forEach(key => {
    const word = S.autoNames[key];
    if (!word) return;
    const saved = remembered.find(it => it.word === word);
    if (saved) {
      if (saved.on) list.push({ ...saved });
    } else if (S.config.auto[key].on) {
      list.push({ word, ...S.config.auto[key] });
    }
  });
  remembered.forEach(it => {
    if (it.on && it.word && !list.some(x => x.word === it.word)) list.push(it);
  });
  list.sort((a, b) => b.word.length - a.word.length);
  return list;
}
function rememberAutoName(key) {
  refreshAutoNames();
  const word = S.autoNames[key];
  if (!word) return;
  const items = S.config.manual || (S.config.manual = []);
  const saved = items.find(it => it.word === word);
  if (saved) {
    // 重复点击只读取已有记录，避免覆盖之前手动修改过的设置。
    renderAutoRows(); return;
  }
  items.push({ word, on: S.config.auto[key].on, style: S.config.auto[key].style,
    custom: S.config.auto[key].custom });
  saveConfig(); renderAutoRows(); renderManualList(); reapply();
}

// ──────────────── 打码渲染 ────────────────
// 思路：对消息容器和发送者名字容器的文本节点做替换，把目标包成 <span class="mh-mask" data-style="...">原文</span>
// 不修改 DOM 之外的实际消息内容，只在显示层加 span，关闭打码时移除 span

function maskTextNode(node, targets) {
  const text = node.nodeValue;
  if (!text || !text.trim()) return false;
  const pattern = targets.map(t => escRegex(t.word)).join('|');
  if (!pattern) return false;
  const re = new RegExp(pattern, 'g');
  if (!re.test(text)) return false;
  re.lastIndex = 0;

  const frag = TOP_DOC.createDocumentFragment();
  let lastIdx = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIdx) {
      frag.appendChild(TOP_DOC.createTextNode(text.slice(lastIdx, m.index)));
    }
    const matched = m[0];
    // targets 已按长度倒序，先找到完全相等的最长 word
    const t = targets.find(x => x.word === matched);
    const span = TOP_DOC.createElement('span');
    span.className = 'mh-mask';
    span.dataset.style = t?.style || 'blur';
    if (t && (t.style === 'text' || t.style === 'emoji')) {
      span.dataset.original = matched;
      span.textContent = t.custom || (t.style === 'emoji' ? '🌸' : 'XX');
    } else {
      span.textContent = matched;
    }
    frag.appendChild(span);
    lastIdx = m.index + matched.length;
  }
  if (lastIdx < text.length) {
    frag.appendChild(TOP_DOC.createTextNode(text.slice(lastIdx)));
  }
  node.parentNode.replaceChild(frag, node);
  return true;
}

function walkAndMask(root, targets) {
  if (!root || !targets.length) return;
  // 只处理消息文本区 + 发送者名字区，避免误伤 UI
  const targetsEls = root.querySelectorAll('.mes_text, .ch_name, .name_text, .mes .timestamp, .mes_block .ch_name');
  targetsEls.forEach(el => {
    // 已经处理过的跳过
    if (el.dataset.mhMasked === '1') return;
    walkTextNodes(el, targets);
    el.dataset.mhMasked = '1';
  });
}

function walkTextNodes(el, targets) {
  // 收集所有文本节点（避开 .mh-mask 内部）
  const nodes = [];
  const walker = TOP_DOC.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.parentNode && n.parentNode.closest('.mh-mask')) return NodeFilter.FILTER_REJECT;
      if (n.parentNode && (n.parentNode.tagName === 'SCRIPT' || n.parentNode.tagName === 'STYLE')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  nodes.forEach(node => maskTextNode(node, targets));
}

function clearMasks(root) {
  if (!root) root = TOP_DOC;
  root.querySelectorAll('.mh-mask').forEach(span => {
    const original = span.dataset.original || span.textContent;
    const text = TOP_DOC.createTextNode(original);
    span.parentNode.replaceChild(text, span);
  });
  root.querySelectorAll('[data-mh-masked="1"]').forEach(el => {
    delete el.dataset.mhMasked;
    // 合并相邻 text node
    el.normalize();
  });
}

function applyMasksAll() {
  const chat = TOP_DOC.getElementById('chat');
  if (!chat) return;
  const targets = collectTargets();
  if (!targets.length) { updateStats(); return; }
  window._awmMaskApplying = true;
  try {
    walkAndMask(chat, targets);
  } finally {
    // 等下一个 microtask 再放开，避免 observer 看到自己的改动
    setTimeout(() => { window._awmMaskApplying = false; }, 50);
  }
  updateStats();
}

function reapply() {
  clearMasks(TOP_DOC.getElementById('chat'));
  if (S.masking) applyMasksAll();
  updateStats();
}

// ──────────────── 截图模式开关 ────────────────
function setMasking(on) {
  S.masking = !!on;
  env.onMaskChange();
  const bubbleImg = TOP_DOC.querySelector('#mh-bubble .mh-bubble-img');
  if (bubbleImg) bubbleImg.src = S.masking ? BUBBLE_IMAGE_MASKING : BUBBLE_IMAGE;
  const root = TOP_DOC.getElementById('mh-root');
  if (root) root.classList.toggle('masking', S.masking);
  const btn = g('mh-toggle-big');
  if (btn) {
    btn.classList.toggle('on', S.masking);
    btn.textContent = S.masking ? '🛡️ 截图模式已开启' : '截图模式';
  }
  if (S.masking) applyMasksAll();
  else clearMasks(TOP_DOC.getElementById('chat'));
  updateStats();
}

// ──────────────── UI ────────────────
function mountUI() {
  if (TOP_DOC.getElementById('mh-root')) return;

  if (!TOP_DOC.getElementById('mh-style')) {
    const style = TOP_DOC.createElement('style');
    style.id = 'mh-style';
    style.textContent = CSS_TEMPLATE;
    TOP_DOC.head.appendChild(style);
  }

  const root = TOP_DOC.createElement('div');
  root.id = 'mh-root';
  root.setAttribute('data-theme', S.config.theme || 'dark');
  if (S.config.hidden) root.classList.add('hidden');
  if (S.masking) root.classList.add('masking');

  root.style.setProperty('--mh-size', S.config.bubbleSize + 'px');
  const bubbleSize = S.config.bubbleSize;
  if (S.config.posX !== null && S.config.posY !== null) {
    root.style.left = clamp(S.config.posX, 0, TOP.innerWidth - bubbleSize) + 'px';
    root.style.top = clamp(S.config.posY, 0, TOP.innerHeight - bubbleSize) + 'px';
  } else {
    root.style.left = Math.round((TOP.innerWidth - bubbleSize) / 2) + 'px';
    root.style.top = Math.round((TOP.innerHeight - bubbleSize) / 2) + 'px';
  }

  root.innerHTML = `
    <div id="mh-panel" class="above right">
      <div class="mh-title">
        <span class="mh-title-icon">${ICONS.mask}<span>截图打码</span></span>
        <span id="mh-x" class="mh-close">${ICONS.close}</span>
      </div>
      <div class="mh-tabs">
        <div class="mh-tab on" data-page="main">截图模式</div>
        <div class="mh-tab" data-page="names">名字管理</div>
        <div class="mh-tab" data-page="setting">设置</div>
      </div>

      <!-- Tab 1 截图模式 -->
      <div class="mh-page on" data-page="main">
        <button id="mh-toggle-big" class="mh-big-btn">截图模式</button>
        <div class="mh-stats" id="mh-stats">未启用</div>
        <div class="mh-hint">
          点击上方按钮开启 / 关闭打码<br>
          开启后匹配的名字 / 关键词会被覆盖
        </div>
      </div>

      <!-- Tab 2 名字管理 -->
      <div class="mh-page" data-page="names">
        <div class="mh-section">
          <div class="mh-section-title">
            <span>自动检测</span>
            <button class="mh-mini-btn" id="mh-refresh-btn">${ICONS.refresh}刷新</button>
          </div>
          <div id="mh-auto-user" class="mh-auto-row" data-key="user"></div>
          <div id="mh-auto-char" class="mh-auto-row" data-key="char"></div>
        </div>

        <div class="mh-section">
          <div class="mh-section-title">手动添加</div>
          <div class="mh-add-row">
            <input class="mh-inp" id="mh-add-input" placeholder="输入要打码的词，回车添加">
            <button class="mh-mini-btn" id="mh-add-btn">${ICONS.plus}</button>
          </div>
          <div class="mh-name-list" id="mh-manual-list"></div>
        </div>
      </div>

      <!-- Tab 3 设置 -->
      <div class="mh-page" data-page="setting">
        <div class="mh-set-row">
          <span>🎨 主题</span>
          <div class="mh-theme-seg" id="mh-theme-seg">
            <div class="mh-theme-opt" data-theme="light">${ICONS.sun}日</div>
            <div class="mh-theme-opt on" data-theme="dark">${ICONS.moon}夜</div>
          </div>
        </div>
        <div class="mh-set-row">
          <span>默认打码样式</span>
          <select class="mh-select" id="mh-default-style">
            ${MASK_STYLES.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}
          </select>
        </div>
        <div class="mh-set-row">
          <span>默认 emoji / 文字</span>
          <input class="mh-inp" id="mh-default-custom" style="max-width:90px;text-align:center;">
        </div>
        <div class="mh-set-row">
          <label for="mh-bubble-size">悬浮按钮大小</label>
          <input id="mh-bubble-size" type="range" min="32" max="72" step="2" value="${S.config.bubbleSize}">
          <span id="mh-bubble-size-value">${S.config.bubbleSize}px</span>
        </div>
        <div class="mh-hint">
          长按悬浮窗 = 隐藏悬浮窗<br>
          隐藏后可在魔法棒菜单中重新显示<br>
          位置自动记忆<br><br>
          <b>截图模式开启时：</b><br>
          • 自动监听新消息和编辑后的消息<br>
          • 关闭后立刻还原所有打码<br>
          • 不会修改实际消息内容
        </div>
      </div>
    </div>
    <div id="mh-bubble" title="点击展开/收起 · 长按隐藏"><img class="mh-bubble-img" src="${BUBBLE_IMAGE}" alt="截图打码"></div>
  `;
  TOP_DOC.body.appendChild(root);
  bindEvents(root);
  applyTheme(S.config.theme || 'dark');
  renderAll();
  void 0;
  console.log('[截图打码] UI 注入完成 ✅');
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ──────────────── 渲染各列表 ────────────────
function renderAll() {
  renderAutoRows();
  renderManualList();
  renderSettings();
  updateStats();
}

function renderAutoRows() {
  refreshAutoNames();
  ['user', 'char'].forEach(key => {
    const row = TOP_DOC.querySelector(`.mh-auto-row[data-key="${key}"]`);
    if (!row) return;
    const label = key === 'user' ? '我（User）' : '角色（Char）';
    const rawName = S.autoNames[key];
    const nameHtml = rawName ? esc(rawName) : '<i>未检测到</i>';
    const saved = (S.config.manual || []).find(it => it.word === rawName);
    const cfg = saved || S.config.auto[key];
    row.innerHTML = `
      <label class="mh-tog-wrap">
        <input type="checkbox" class="mh-auto-on" ${cfg.on ? 'checked' : ''}>
        <span class="mh-tog-mini"></span>
      </label>
      <div class="mh-name-info">
        <div class="mh-name-label">${label}</div>
        <div class="mh-name-value">${nameHtml}</div>
      </div>
      <select class="mh-select mh-auto-style">
        ${MASK_STYLES.map(s => `<option value="${s.id}" ${cfg.style === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
      </select>
      <input class="mh-inp mh-auto-custom" value="${esc(cfg.custom || '')}" placeholder="${cfg.style === 'emoji' ? '🌸' : 'XX'}" style="max-width:60px;">
      <button type="button" class="mh-remember" title="${saved ? '已加入记忆区' : '加入记忆区'}" aria-label="${saved ? '已加入记忆区' : '加入记忆区'}" ${!rawName || saved ? 'disabled' : ''}>＋</button>
    `;
    row.querySelector('.mh-remember').addEventListener('click', () => rememberAutoName(key));
    row.querySelector('.mh-auto-on').addEventListener('change', e => {
      cfg.on = e.target.checked;
      saveConfig(); renderManualList(); reapply();
    });
    row.querySelector('.mh-auto-style').addEventListener('change', e => {
      cfg.style = e.target.value;
      saveConfig(); renderManualList(); reapply();
    });
    row.querySelector('.mh-auto-custom').addEventListener('input', e => {
      cfg.custom = e.target.value;
      saveConfig(); renderManualList(); reapply();
    });
  });
}

function renderManualList() {
  const box = g('mh-manual-list');
  if (!box) return;
  const list = S.config.manual || [];
  if (!list.length) {
    box.innerHTML = '<div class="mh-empty">手动添加的词会显示在这里</div>';
    return;
  }
  box.innerHTML = list.map((it, i) => `
    <div class="mh-name-item" data-i="${i}">
      <label class="mh-tog-wrap">
        <input type="checkbox" class="mh-item-on" ${it.on ? 'checked' : ''}>
        <span class="mh-tog-mini"></span>
      </label>
      <span class="mh-item-word" title="${esc(it.word)}">${esc(it.word)}</span>
      <select class="mh-select mh-item-style">
        ${MASK_STYLES.map(s => `<option value="${s.id}" ${it.style === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
      </select>
      <input class="mh-inp mh-item-custom" value="${esc(it.custom || '')}" placeholder="${it.style === 'emoji' ? '🌸' : ''}" style="max-width:50px;">
      <button class="mh-del-btn" title="删除">${ICONS.trash}</button>
    </div>
  `).join('');
  box.querySelectorAll('.mh-name-item').forEach(item => {
    const i = +item.dataset.i;
    item.querySelector('.mh-item-on').addEventListener('change', e => {
      S.config.manual[i].on = e.target.checked;
      saveConfig(); reapply();
    });
    item.querySelector('.mh-item-style').addEventListener('change', e => {
      S.config.manual[i].style = e.target.value;
      saveConfig(); reapply();
    });
    item.querySelector('.mh-item-custom').addEventListener('input', e => {
      S.config.manual[i].custom = e.target.value;
      saveConfig(); reapply();
    });
    item.querySelector('.mh-del-btn').addEventListener('click', () => {
      S.config.manual.splice(i, 1);
      saveConfig(); renderManualList(); reapply();
    });
  });
}

function renderSettings() {
  const ds = g('mh-default-style');
  const dc = g('mh-default-custom');
  if (ds) ds.value = S.config.defaultStyle || 'blur';
  if (dc) dc.value = S.config.defaultCustom || '';
}

function updateStats() {
  const el = g('mh-stats');
  if (!el) return;
  if (!S.masking) {
    el.textContent = '未启用';
    el.className = 'mh-stats';
    return;
  }
  const targets = collectTargets();
  const cnt = TOP_DOC.querySelectorAll('.mh-mask').length;
  el.textContent = `打码中 · ${targets.length} 个词 · ${cnt} 处替换`;
  el.className = 'mh-stats on';
}

// ──────────────── 事件 ────────────────
function bindEvents(root) {
  const panel = g('mh-panel'), bubble = g('mh-bubble');

  // Tab 切换
  TOP_DOC.querySelectorAll('.mh-tab').forEach(t => {
    t.addEventListener('click', () => {
      TOP_DOC.querySelectorAll('.mh-tab').forEach(x => x.classList.remove('on'));
      t.classList.add('on');
      TOP_DOC.querySelectorAll('.mh-page').forEach(p => p.classList.remove('on'));
      TOP_DOC.querySelector(`.mh-page[data-page="${t.dataset.page}"]`).classList.add('on');
    });
  });

  g('mh-x').addEventListener('click', () => panel.classList.remove('open'));

  // 截图模式大按钮
  g('mh-toggle-big').addEventListener('click', () => setMasking(!S.masking));

  // 刷新自动检测
  g('mh-refresh-btn').addEventListener('click', () => {
    renderAutoRows();
    reapply();
  });

  // 手动添加
  const addInp = g('mh-add-input');
  const doAdd = () => {
    const v = addInp.value.trim();
    if (!v) return;
    if ((S.config.manual || []).find(x => x.word === v)) {
      addInp.value = ''; return;
    }
    S.config.manual.push({
      word: v, on: true,
      style: S.config.defaultStyle,
      custom: S.config.defaultCustom,
    });
    saveConfig();
    addInp.value = '';
    renderManualList();
    reapply();
  };
  g('mh-add-btn').addEventListener('click', doAdd);
  addInp.addEventListener('keydown', e => { if (e.key === 'Enter') doAdd(); });

  // 主题
  TOP_DOC.querySelectorAll('.mh-theme-opt').forEach(o => {
    o.classList.toggle('on', o.dataset.theme === (S.config.theme || 'dark'));
    o.addEventListener('click', () => applyTheme(o.dataset.theme));
  });

  // 默认样式
  g('mh-default-style').addEventListener('change', e => {
    S.config.defaultStyle = e.target.value; saveConfig();
  });
  g('mh-default-custom').addEventListener('input', e => {
    S.config.defaultCustom = e.target.value; saveConfig();
  });

  g('mh-bubble-size').addEventListener('input', e => {
    S.config.bubbleSize = Number(e.target.value);
    root.style.setProperty('--mh-size', S.config.bubbleSize + 'px');
    g('mh-bubble-size-value').textContent = S.config.bubbleSize + 'px';
    root.style.left = clamp(root.getBoundingClientRect().left, 0, Math.max(0, TOP.innerWidth - S.config.bubbleSize)) + 'px';
    root.style.top = clamp(root.getBoundingClientRect().top, 0, Math.max(0, TOP.innerHeight - S.config.bubbleSize)) + 'px';
    S.config.posX = root.getBoundingClientRect().left;
    S.config.posY = root.getBoundingClientRect().top;
    saveConfig();
  });

  // 气泡：点击 = 切换面板；长按 = 隐藏
  // The fishboard launcher handles short and long presses.
}

function setupBubble(root, bubble, panel) {
  // 状态机：idle → pressing → (moving | longpressed) → idle
  // pressing: 按下还没决定是 click/drag/longpress
  // moving:   已经移动超过阈值，进入拖动
  // longpressed: 长按定时器触发，已经隐藏，等抬起就重置
  let state = 'idle';
  let sx = 0, sy = 0, ox = 0, oy = 0;
  let pressTimer = null;
  const LONG_PRESS_MS = 600;
  const MOVE_THRESHOLD = 5;

  const clearTimer = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

  const onStart = (cx, cy) => {
    state = 'pressing';
    const r = root.getBoundingClientRect();
    sx = cx; sy = cy; ox = r.left; oy = r.top;
    bubble.classList.add('dragging');
    pressTimer = setTimeout(() => {
      if (state === 'pressing') {
        state = 'longpressed';
        bubble.classList.remove('dragging');
        setHidden(true);
      }
      pressTimer = null;
    }, LONG_PRESS_MS);
  };

  const onMove = (cx, cy) => {
    if (state !== 'pressing' && state !== 'moving') return;
    const dx = cx - sx, dy = cy - sy;
    if (state === 'pressing' && Math.abs(dx) + Math.abs(dy) > MOVE_THRESHOLD) {
      state = 'moving';
      clearTimer();
    }
    if (state !== 'moving') return;
    const winW = TOP.innerWidth, winH = TOP.innerHeight;
    const newX = clamp(ox + dx, 0, Math.max(0, winW - S.config.bubbleSize));
    const newY = clamp(oy + dy, 0, Math.max(0, winH - S.config.bubbleSize));
    root.style.left = newX + 'px';
    root.style.top = newY + 'px';
    panel.classList.toggle('above', newY > winH / 2);
    panel.classList.toggle('below', newY <= winH / 2);
    panel.classList.toggle('right', newX > winW / 2);
    panel.classList.toggle('left', newX <= winW / 2);
  };

  const onEnd = () => {
    clearTimer();
    bubble.classList.remove('dragging');
    const prevState = state;
    state = 'idle';
    if (prevState === 'pressing') {
      // 短按 → 切换面板
      panel.classList.toggle('open');
    } else if (prevState === 'moving') {
      const r = root.getBoundingClientRect();
      S.config.posX = r.left; S.config.posY = r.top;
      saveConfig();
    }
    // longpressed: 已经处理过，啥也不做
  };

  bubble.addEventListener('mousedown', e => { onStart(e.clientX, e.clientY); e.preventDefault(); });
  TOP_DOC.addEventListener('mousemove', e => onMove(e.clientX, e.clientY));
  TOP_DOC.addEventListener('mouseup', onEnd);
  bubble.addEventListener('touchstart', e => { e.preventDefault(); const t = e.touches[0]; onStart(t.clientX, t.clientY); }, { passive: false });
  TOP_DOC.addEventListener('touchmove', e => { if (state === 'idle') return; const t = e.touches[0]; onMove(t.clientX, t.clientY); }, { passive: true });
  TOP_DOC.addEventListener('touchend', e => { if (state !== 'idle') { e.preventDefault(); onEnd(); } }, { passive: false });
  TOP_DOC.addEventListener('touchcancel', () => { clearTimer(); state = 'idle'; bubble.classList.remove('dragging'); });
}

function applyTheme(theme) {
  const root = TOP_DOC.getElementById('mh-root');
  if (root) root.setAttribute('data-theme', theme);
  S.config.theme = theme;
  saveConfig();
  TOP_DOC.querySelectorAll('.mh-theme-opt').forEach(o => {
    o.classList.toggle('on', o.dataset.theme === theme);
  });
}

function setHidden(hide) {
  const root = TOP_DOC.getElementById('mh-root');
  if (root) root.classList.toggle('hidden', hide);
  S.config.hidden = hide;
  saveConfig();
  const wandText = TOP_DOC.getElementById('mh-wand-toggle-text');
  if (wandText) wandText.textContent = hide ? '显示截图打码' : '隐藏截图打码';
}

// ──────────────── 魔法棒菜单注入 ────────────────
function injectWandMenu() {
  const tryInject = () => {
    const menu = TOP_DOC.getElementById('extensionsMenu');
    if (!menu) return false;
    if (TOP_DOC.getElementById('mh-wand-entry')) return true;

    const item = TOP_DOC.createElement('div');
    item.id = 'mh-wand-entry';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.style.cssText = 'cursor:pointer;';
    item.innerHTML = `
      <div class="fa-solid fa-mask extensionsMenuExtensionButton" style="min-width:20px;text-align:center;"></div>
      <span id="mh-wand-toggle-text">${S.config.hidden ? '显示截图打码' : '隐藏截图打码'}</span>
    `;
    item.addEventListener('click', () => setHidden(!S.config.hidden));
    menu.appendChild(item);
    return true;
  };

  if (!tryInject()) {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (tryInject() || tries >= 10) clearInterval(t);
    }, 800);
  }
}

// ──────────────── 自动监听新消息 ────────────────
function startChatObserver() {
  if (window._awmMaskChatObs) return;
  const obs = new MutationObserver(muts => {
    if (!S.masking) return;
    if (window._awmMaskApplying) return;
    let need = false;
    for (const m of muts) {
      if (m.addedNodes.length || m.type === 'characterData') { need = true; break; }
    }
    if (need) {
      clearTimeout(window._awmMaskDebounce);
      window._awmMaskDebounce = setTimeout(() => {
        applyMasksAll();
      }, 120);
    }
  });
  const chat = TOP_DOC.getElementById('chat');
  if (chat) {
    obs.observe(chat, { childList: true, subtree: true, characterData: true });
    window._awmMaskChatObs = obs;
  }
}

// ──────────────── UI 保活 ────────────────
function startRootObserver() {
  if (window._awmMaskRootObs) return;
  window._awmMaskRootObs = new MutationObserver(() => {
    if (!TOP_DOC.getElementById('mh-root')) { mountUI(); }
    if (!TOP_DOC.getElementById('mh-wand-entry')) void 0;
    if (!window._awmMaskChatObs && TOP_DOC.getElementById('chat')) startChatObserver();
  });
  window._awmMaskRootObs.observe(TOP_DOC.body, { childList: true, subtree: true });
}

// ──────────────── 监听酒馆事件，切换角色卡时刷新 ────────────────
function bindTavernEvents() {
  try {
    const ev = TOP.TavernHelper?.eventOn;
    const types = TOP.tavern_events || TOP.TavernHelper?.tavern_events;
    if (ev && types) {
      const refresh = () => {
        refreshAutoNames();
        renderAutoRows();
        reapply();
      };
      ['CHAT_CHANGED', 'CHARACTER_EDITED', 'MESSAGE_RECEIVED', 'MESSAGE_SENT', 'MESSAGE_EDITED'].forEach(name => {
        const evt = types[name];
        if (evt) ev(evt, refresh);
      });
    }
  } catch(e) { console.warn('[截图打码] 绑定酒馆事件失败:', e); }
}

// ──────────────── 启动 ────────────────
function init() {
  mountUI();
  startManualPersistence();
  // Fishboard owns the embedded UI lifecycle.
  startChatObserver();
  bindTavernEvents();
  refreshAutoNames();
  renderAutoRows();
  // 延迟重试，兼容酒馆 context 加载较慢的情况
  [400, 1000, 2500].forEach(ms => {
    setTimeout(() => { renderAutoRows(); if (S.masking) reapply(); }, ms);
  });
  console.log('[截图打码] v1.8 ✅');
}

// ──────────────── CSS ────────────────
const CSS_TEMPLATE = `
#mh-root.awm-mask-embedded{position:relative!important;left:auto!important;top:auto!important;width:100%!important;display:block!important;z-index:auto!important}
#mh-root.awm-mask-embedded #mh-panel{position:relative!important;inset:auto!important;width:100%!important;max-width:none!important;max-height:none!important;display:flex!important;opacity:1!important;visibility:visible!important;transform:none!important}
#mh-root.awm-mask-embedded #mh-bubble,#mh-root.awm-mask-embedded #mh-x,#mh-root.awm-mask-embedded [data-page="names"]{display:none!important}

  #mh-root[data-theme="dark"] {
    --mh-bubble-bg: rgba(255,255,255,0.12);
    --mh-bubble-border: rgba(255,255,255,0.25);
    --mh-bubble-shadow: 0 8px 32px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.2);
    --mh-bubble-shadow-hover: 0 12px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.25);
    --mh-bubble-icon: #b8b8c8;
    --mh-panel-bg: rgba(20,18,30,0.78);
    --mh-panel-border: rgba(255,255,255,0.12);
    --mh-panel-shadow: 0 16px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.08);
    --mh-text: #e2d9f3;
    --mh-text-mute: #9d8fb5;
    --mh-text-dim: #6b6080;
    --mh-text-faint: #4b5563;
    --mh-accent: #c4b5fd;
    --mh-accent2: #a78bfa;
    --mh-danger: #f472b6;
    --mh-card-bg: rgba(0,0,0,0.25);
    --mh-card-border: rgba(255,255,255,0.06);
    --mh-btn-bg: rgba(255,255,255,0.04);
    --mh-btn-border: rgba(255,255,255,0.08);
    --mh-btn-hover-bg: rgba(255,255,255,0.08);
    --mh-input-bg: rgba(0,0,0,0.3);
    --mh-tab-bg: rgba(0,0,0,0.2);
    --mh-tab-active: rgba(255,255,255,0.08);
    --mh-hint-bg: rgba(0,0,0,0.2);
  }
  #mh-root[data-theme="light"] {
    --mh-bubble-bg: rgba(255,255,255,0.7);
    --mh-bubble-border: rgba(180,160,220,0.5);
    --mh-bubble-shadow: 0 8px 28px rgba(167,139,250,0.25), inset 0 1px 0 rgba(255,255,255,0.8);
    --mh-bubble-shadow-hover: 0 12px 36px rgba(167,139,250,0.4), inset 0 1px 0 rgba(255,255,255,0.9);
    --mh-bubble-icon: #7c5fc7;
    --mh-panel-bg: rgba(252,248,255,0.85);
    --mh-panel-border: rgba(180,160,220,0.35);
    --mh-panel-shadow: 0 16px 50px rgba(167,139,250,0.25), inset 0 1px 0 rgba(255,255,255,0.9);
    --mh-text: #3d2960;
    --mh-text-mute: #7c5fc7;
    --mh-text-dim: #9d85c8;
    --mh-text-faint: #c7b9dd;
    --mh-accent: #6d4cb8;
    --mh-accent2: #8b5cf6;
    --mh-danger: #d946ef;
    --mh-card-bg: rgba(255,255,255,0.55);
    --mh-card-border: rgba(180,160,220,0.25);
    --mh-btn-bg: rgba(255,255,255,0.5);
    --mh-btn-border: rgba(180,160,220,0.3);
    --mh-btn-hover-bg: rgba(255,255,255,0.85);
    --mh-input-bg: rgba(255,255,255,0.6);
    --mh-tab-bg: rgba(180,160,220,0.15);
    --mh-tab-active: rgba(255,255,255,0.85);
    --mh-hint-bg: rgba(255,255,255,0.45);
  }

  #mh-root {
    position: fixed !important;
    z-index: 2147483646 !important;
    user-select: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    touch-action: none;
  }
  #mh-root.hidden { display: none !important; }

  #mh-bubble {
    width: var(--mh-size); height: var(--mh-size); border-radius: 0; box-sizing: border-box; padding: 0; touch-action: none;
    background: transparent !important;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    border: 0;
    box-shadow: none;
    cursor: grab !important;
    display: flex !important;
    align-items: center; justify-content: center;
    color: var(--mh-bubble-icon);
    transition: transform 0.15s ease, box-shadow 0.2s, background 0.3s, color 0.3s;
    position: relative;
  }
  .mh-bubble-img { width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
  #mh-bubble:hover {
    transform: scale(1.05);
    box-shadow: none;
  }
  #mh-bubble.dragging { cursor: grabbing !important; transform: scale(1.1); }

  /* 截图模式不绘制外圈或底色，保留 PNG 自身的透明边缘。 */
  #mh-root.masking #mh-bubble { background: transparent !important; animation: mh-glow 1.6s ease-in-out infinite; }
  @keyframes mh-glow {
    0%, 100% { filter: drop-shadow(0 0 3px rgba(244,114,182,.55)); }
    50% { filter: drop-shadow(0 0 12px rgba(244,114,182,.95)); }
  }
  #mh-root.masking #mh-bubble::before { content: none !important; }

  #mh-panel {
    position: absolute !important;
    width: 320px;
    max-height: 70vh;
    overflow-y: auto;
    background: var(--mh-panel-bg);
    backdrop-filter: blur(24px) saturate(180%);
    -webkit-backdrop-filter: blur(24px) saturate(180%);
    border: 1px solid var(--mh-panel-border);
    border-radius: 20px;
    padding: 16px;
    display: none;
    box-shadow: var(--mh-panel-shadow);
    color: var(--mh-text);
    transition: background 0.3s, border-color 0.3s, color 0.3s;
    scrollbar-width: thin;
    scrollbar-color: var(--mh-btn-border) transparent;
  }
  #mh-panel::-webkit-scrollbar { width: 4px; }
  #mh-panel::-webkit-scrollbar-thumb { background: var(--mh-btn-border); border-radius: 2px; }
  #mh-panel.open { display: block !important; }
  #mh-panel.above { bottom: 66px; }
  #mh-panel.below { top: 66px; }
  #mh-panel.right { right: 0; }
  #mh-panel.left { left: 0; }
  @media (max-width: 600px) {
    #mh-panel.open {
      position: fixed !important;
      left: 50vw !important;
      top: 50vh !important;
      right: auto !important;
      bottom: auto !important;
      transform: translate(-50%, -50%);
      width: min(340px, calc(100vw - 24px));
      box-sizing: border-box;
      max-height: min(78vh, calc(100dvh - 24px));
      z-index: 2147483647;
      touch-action: pan-y;
    }
  }

  .mh-title {
    font-size: 12px;
    color: var(--mh-accent);
    letter-spacing: .1em;
    margin-bottom: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .mh-title-icon { display: flex; align-items: center; gap: 8px; color: var(--mh-accent2); }
  .mh-close { cursor: pointer; color: var(--mh-text-dim); display: flex; align-items: center; padding: 4px; border-radius: 6px; transition: all .15s; }
  .mh-close:hover { color: var(--mh-accent); background: var(--mh-btn-hover-bg); }

  .mh-tabs {
    display: flex; gap: 4px; margin-bottom: 12px;
    background: var(--mh-tab-bg); border-radius: 10px; padding: 3px;
  }
  .mh-tab {
    flex: 1; font-size: 11px; text-align: center;
    padding: 5px 0; border-radius: 7px; cursor: pointer;
    color: var(--mh-text-dim); transition: all .2s;
  }
  .mh-tab.on { background: var(--mh-tab-active); color: var(--mh-accent); }
  .mh-page { display: none; } .mh-page.on { display: block; }

  /* 大按钮 */
  .mh-big-btn {
    width: 100%; padding: 14px 0;
    background: var(--mh-btn-bg);
    border: 1px solid var(--mh-btn-border);
    border-radius: 12px;
    color: var(--mh-text-mute);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: all .25s;
    margin-bottom: 10px;
    letter-spacing: 0.05em;
  }
  .mh-big-btn:hover { background: var(--mh-btn-hover-bg); }
  .mh-big-btn.on {
    background: linear-gradient(135deg, rgba(167,139,250,0.4), rgba(244,114,182,0.35));
    border-color: rgba(244,114,182,0.5);
    color: #fff;
    box-shadow: 0 4px 16px rgba(244,114,182,0.25);
  }
  .mh-big-btn:active { transform: scale(0.98); }

  .mh-stats {
    text-align: center;
    font-size: 10px;
    font-family: monospace;
    color: var(--mh-text-dim);
    padding: 8px;
    background: var(--mh-card-bg);
    border: 1px solid var(--mh-card-border);
    border-radius: 8px;
    margin-bottom: 10px;
  }
  .mh-stats.on { color: var(--mh-accent); }

  .mh-hint {
    font-size: 10px;
    color: var(--mh-text-dim);
    line-height: 1.7;
    padding: 8px 10px;
    background: var(--mh-hint-bg);
    border-radius: 8px;
  }
  .mh-hint code {
    background: var(--mh-card-bg);
    padding: 1px 5px;
    border-radius: 3px;
    color: var(--mh-accent);
    font-size: 9px;
  }

  /* 区段 */
  .mh-section { margin-bottom: 14px; }
  .mh-section-title {
    font-size: 11px;
    color: var(--mh-accent);
    margin-bottom: 6px;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--mh-card-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  /* 自动检测行 */
  .mh-auto-row {
    display: flex; align-items: center; gap: 6px;
    padding: 6px 4px;
    border-radius: 8px;
  }
  .mh-name-info {
    flex: 1;
    min-width: 0;
  }
  .mh-name-label {
    font-size: 9px;
    color: var(--mh-text-dim);
    font-family: monospace;
  }
  .mh-name-value {
    font-size: 11px;
    color: var(--mh-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mh-name-value i { color: var(--mh-text-faint); font-style: italic; }

  /* 名字列表项 */
  .mh-name-list {
    max-height: 180px;
    overflow-y: auto;
    margin-top: 6px;
    scrollbar-width: thin;
  }
  .mh-name-list::-webkit-scrollbar { width: 3px; }
  .mh-name-list::-webkit-scrollbar-thumb {
    background: var(--mh-btn-border); border-radius: 2px;
  }
  .mh-name-item {
    display: flex; align-items: center; gap: 5px;
    padding: 5px 4px;
    border-radius: 6px;
    margin-bottom: 3px;
    transition: background .1s;
  }
  .mh-name-item:hover { background: var(--mh-btn-hover-bg); }
  .mh-item-word {
    flex: 1; min-width: 0;
    font-size: 11px;
    color: var(--mh-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mh-empty {
    text-align: center;
    color: var(--mh-text-faint);
    font-size: 10px;
    padding: 14px 0;
    font-family: monospace;
  }

  /* 迷你开关 */
  .mh-tog-wrap {
    position: relative;
    width: 28px; height: 16px;
    cursor: pointer;
    flex-shrink: 0;
    display: inline-block;
  }
  .mh-tog-wrap input { opacity: 0; width: 100%; height: 100%; position: absolute; cursor: pointer; margin: 0; }
  .mh-tog-mini {
    position: absolute; inset: 0;
    background: var(--mh-btn-bg);
    border: 1px solid var(--mh-btn-border);
    border-radius: 8px;
    transition: all .2s;
  }
  .mh-tog-mini::after {
    content: '';
    position: absolute; top: 1px; left: 1px;
    width: 12px; height: 12px;
    background: #fff;
    border-radius: 50%;
    transition: transform .2s;
    box-shadow: 0 1px 2px rgba(0,0,0,0.2);
  }
  .mh-tog-wrap input:checked ~ .mh-tog-mini {
    background: rgba(167,139,250,0.4);
    border-color: rgba(167,139,250,0.5);
  }
  .mh-tog-wrap input:checked ~ .mh-tog-mini::after { transform: translateX(12px); }

  /* 输入和选择 */
  .mh-inp {
    flex: 1; min-width: 0;
    background: var(--mh-input-bg);
    border: 1px solid var(--mh-btn-border);
    border-radius: 8px;
    color: var(--mh-text);
    font-size: 11px;
    padding: 5px 8px;
    outline: none;
    transition: border-color .2s;
  }
  .mh-inp:focus { border-color: rgba(167,139,250,0.5); }
  .mh-inp::placeholder { color: var(--mh-text-faint); }

  .mh-select {
    background: var(--mh-input-bg);
    border: 1px solid var(--mh-btn-border);
    border-radius: 8px;
    color: var(--mh-text);
    font-size: 10px;
    padding: 4px 6px;
    outline: none;
    cursor: pointer;
    flex-shrink: 0;
    max-width: 80px;
  }

  /* 按钮 */
  .mh-mini-btn {
    background: rgba(167,139,250,0.2);
    border: 1px solid rgba(167,139,250,0.35);
    border-radius: 8px;
    color: var(--mh-accent);
    font-size: 10px;
    padding: 4px 8px;
    cursor: pointer;
    transition: all .15s;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .mh-remember {
    flex: 0 0 22px; width: 22px; height: 22px; padding: 0;
    border: 0; border-radius: 5px; background: transparent;
    color: var(--mh-text); font-size: 20px; line-height: 20px;
    cursor: pointer;
  }
  .mh-remember:hover:not(:disabled) { background: var(--mh-btn-hover-bg); }
  .mh-remember:disabled { opacity: .3; cursor: default; }
  .mh-mini-btn:hover { background: rgba(167,139,250,0.3); }
  .mh-mini-btn:disabled { opacity: .5; cursor: wait; }

  .mh-add-row {
    display: flex; gap: 5px; margin-bottom: 4px;
  }

  .mh-del-btn {
    background: none; border: none;
    color: var(--mh-text-dim);
    cursor: pointer; padding: 2px;
    display: flex; align-items: center;
    border-radius: 4px;
    transition: color .15s;
    flex-shrink: 0;
  }
  .mh-del-btn:hover { color: var(--mh-danger); }

  /* 设置行 */
  .mh-set-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0;
    border-top: 1px solid var(--mh-card-border);
    font-size: 11px;
    color: var(--mh-text-mute);
    gap: 8px;
  }
  .mh-set-row:first-child { border-top: none; }

  .mh-theme-seg {
    display: flex;
    background: var(--mh-tab-bg);
    border-radius: 8px;
    padding: 2px;
  }
  .mh-theme-opt {
    padding: 4px 10px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 11px;
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--mh-text-dim);
    transition: all .2s;
  }
  .mh-theme-opt.on { background: var(--mh-tab-active); color: var(--mh-accent); }

  /* ───────────────── 打码样式（消息内 span） ───────────────── */
  .mh-mask {
    display: inline;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0;
    transition: filter .15s;
  }
  .mh-mask[data-style="blur"] {
    filter: blur(5px);
    background: transparent !important;
    padding: 0;
  }
  .mh-mask[data-style="black"] {
    background: #000 !important;
    color: #000 !important;
    border-radius: 3px;
    padding: 0 2px;
  }
  .mh-mask[data-style="mosaic"] {
    background-image:
      linear-gradient(45deg, #888 25%, transparent 25%),
      linear-gradient(-45deg, #888 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #888 75%),
      linear-gradient(-45deg, transparent 75%, #aaa 75%);
    background-size: 6px 6px;
    background-position: 0 0, 0 3px, 3px -3px, -3px 0;
    color: transparent !important;
    border-radius: 3px;
    padding: 0 2px;
  }
  .mh-mask[data-style="text"], .mh-mask[data-style="emoji"] {
    background: transparent !important;
    color: inherit;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0;
  }
`;

// ──────────────── 启动 ────────────────
init();

function collectTargets(){const bound=env.boundTargets();const words=new Set(bound.map(x=>x.word));return [...bound,...collectLegacyTargets().filter(x=>!words.has(x.word)&&!env.blockedWords().has(x.word))].sort((a,b)=>b.word.length-a.word.length);}
S.config.auto.user.on=false;S.config.auto.char.on=false;
g('mh-bubble-size')?.addEventListener('input',event=>window.__awmLauncherSize?.(event.target.value));
const ownedRoot=TOP_DOC.getElementById('mh-root');
return {icons:()=>[BUBBLE_IMAGE,BUBBLE_IMAGE_MASKING],active:()=>S.masking,toggle:()=>setMasking(!S.masking),refresh:reapply,mount(host){ownedRoot.classList.add('awm-mask-embedded');ownedRoot.classList.remove('hidden');host.append(ownedRoot);g('mh-panel')?.classList.add('open');},async dispose(){if(manualIO.dirty)await syncManual();manualIO.disposed=true;setMasking(false);window._awmMaskChatObs?.disconnect();window._awmMaskRootObs?.disconnect();ownedRoot.remove();g('mh-style')?.remove();g('mh-wand-entry')?.remove();}};
}
