/* ============================================================
   云同步层：WorkBuddy 云服务（登录 + 进度快照）
   - 仅线上（http/https）启用；本地 file:// 保持纯本机
   - 进度以「每张卡片最近一次作答」为准合并，冲突保守取作答次数较多的一份
   ============================================================ */

const CLOUD_CFG = {
  endpoint: 'https://wbapp-c671adra9izmrmbo7R72eu.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_c671AdRa9izmrmbo7R72eu_nAobzFkPDh10a3wHMhbKvh7TPGeOelQ0'
};

const CLOUD = {
  enabled: false,          // 运行环境是否支持
  ready: false,            // SDK 初始化成功
  user: null,              // 已登录用户
  status: 'off',           // off | anon | syncing | synced | error
  lastAt: 0,
  error: '',
  busy: false,
  pending: 0
};
let cloudClient = null;
let cloudPushTimer = null;
let cloudAuthWired = false;

function cloudSupported() {
  return (location.protocol === 'https:' || location.protocol === 'http:') && !!window.WorkBuddyCloud;
}

function cloudInit() {
  if (CLOUD.ready) return true;
  CLOUD.enabled = cloudSupported();
  if (!CLOUD.enabled) { CLOUD.status = 'off'; return false; }
  try {
    cloudClient = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: CLOUD_CFG.endpoint,
      oauthRelayBaseUrl: CLOUD_CFG.oauthRelayBaseUrl,
      publishableKey: CLOUD_CFG.publishableKey
    });
    CLOUD.ready = true;
    return true;
  } catch (e) {
    CLOUD.status = 'error';
    CLOUD.error = (e && e.message) || '云服务初始化失败';
    return false;
  }
}

/* ---------- 登录态 ---------- */
function cloudSessionUser(session) {
  return session && session.user ? session.user : null;
}

async function cloudHandleCallback() {
  const url = new URL(location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return false;
  const provider = url.searchParams.get('provider');
  if (provider !== 'workbuddy' && provider !== 'wechat') return false;
  const fn = provider === 'workbuddy' ? cloudClient.auth.handleWorkBuddyCallback : cloudClient.auth.handleWechatWebCallback;
  if (typeof fn !== 'function') { CLOUD.status = 'error'; CLOUD.error = '当前 SDK 不支持该登录方式'; return false; }
  try {
    const { data, error } = await fn.call(cloudClient.auth);
    if (error) { CLOUD.status = 'error'; CLOUD.error = error.message || '登录回调失败'; return false; }
    if (data) {
      ['code', 'state', 'provider'].forEach(k => url.searchParams.delete(k));
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      return true;
    }
  } catch (e) {
    CLOUD.status = 'error';
    CLOUD.error = (e && e.message) || '登录回调失败';
  }
  return false;
}

async function cloudBoot() {
  if (!cloudInit()) { renderCloudBits(); return; }
  await cloudHandleCallback();
  try {
    const { data, error } = await cloudClient.auth.getSession();
    if (error) throw error;
    CLOUD.user = cloudSessionUser(data);
    CLOUD.status = CLOUD.user ? 'synced' : 'anon';
    if (CLOUD.user) {
      cloudWireAuth();
      await cloudSync(true);
    }
  } catch (e) {
    CLOUD.status = 'error';
    CLOUD.error = (e && e.message) || '读取登录状态失败';
  }
  renderCloudBits();
}

function cloudWireAuth() {
  if (cloudAuthWired || !cloudClient) return;
  cloudAuthWired = true;
  try {
    cloudClient.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') { CLOUD.user = null; CLOUD.status = 'anon'; renderCloudBits(); }
      else if (session && session.user) { CLOUD.user = session.user; renderCloudBits(); }
    });
  } catch (e) { /* 老版本 SDK 无此方法时忽略 */ }
}

async function cloudLogin(provider) {
  if (!cloudInit()) return { error: { message: '当前环境不支持云同步' } };
  const back = new URL(location.href);
  back.pathname = '/';
  ['code', 'state', 'provider'].forEach(k => back.searchParams.delete(k));
  const { data, error } = await cloudClient.auth.signInWithOAuth({ provider, redirectTo: back.toString() });
  if (error) return { error };
  if (!data || !data.url) return { error: { message: '未获取到登录地址' } };
  location.assign(data.url);
  return { redirecting: true };
}

let cloudOtp = null;
async function cloudSendCode(phone) {
  if (!/^1\d{10}$/.test(phone)) return { error: { message: '请输入正确的 11 位手机号' } };
  if (!cloudInit()) return { error: { message: '当前环境不支持云同步' } };
  const { data, error } = await cloudClient.auth.sendOtp({ phone });
  if (error) return { error };
  cloudOtp = { phone, verificationId: data.verificationId, isExistingUser: data.isExistingUser };
  return { ok: true };
}
async function cloudVerifyCode(phone, token) {
  if (!cloudOtp || cloudOtp.phone !== phone) return { error: { message: '请先获取该手机号的验证码' } };
  if (!/^\d{4,8}$/.test(token)) return { error: { message: '请输入短信中的验证码' } };
  const { data, error } = await cloudClient.auth.verifyOtp({
    phone: phone,
    verificationId: cloudOtp.verificationId,
    isExistingUser: cloudOtp.isExistingUser,
    token: token
  });
  if (error) return { error };
  cloudOtp = null;
  CLOUD.user = cloudSessionUser(data);
  CLOUD.status = CLOUD.user ? 'synced' : 'anon';
  cloudWireAuth();
  await cloudSync(true);
  return { ok: true };
}

async function cloudLogout() {
  try { await cloudClient.auth.signOut(); } catch (e) { /* 忽略 */ }
  CLOUD.user = null; CLOUD.status = 'anon'; CLOUD.lastAt = 0;
  renderCloudBits();
}

/* ---------- 合并 ---------- */
function mergeCard(x, y) {
  if (!x) return y;
  if (!y) return x;
  // 以作答次数较多的一份为准；相同次数取更近的一次
  let base = x, other = y;
  if ((y.a || 0) > (x.a || 0) || ((y.a || 0) === (x.a || 0) && (y.t || 0) > (x.t || 0))) { base = y; other = x; }
  const a = Math.max(x.a || 0, y.a || 0);
  const c = clamp(Math.max(x.c || 0, y.c || 0), 0, a);
  return {
    a, c,
    g: base.g != null ? base.g : (other.g != null ? other.g : null),
    t: Math.max(x.t || 0, y.t || 0),
    f: !!(x.f || y.f),
    best: Math.max(x.best || 0, y.best || 0),
    title: base.title || other.title || ''
  };
}
function mergeProgress(remote, local) {
  const cards = {};
  const ids = new Set(Object.keys((remote && remote.cards) || {}).concat(Object.keys((local && local.cards) || {})));
  ids.forEach(id => {
    const m = mergeCard((local.cards || {})[id], (remote.cards || {})[id]);
    if (m && m.a) cards[id] = m;
  });
  const days = {};
  const dks = new Set(Object.keys((remote && remote.days) || {}).concat(Object.keys((local && local.days) || {})));
  dks.forEach(k => {
    const a = Math.max(((local.days || {})[k] || {}).a || 0, ((remote.days || {})[k] || {}).a || 0);
    if (!a) return;
    const c = Math.max(((local.days || {})[k] || {}).c || 0, ((remote.days || {})[k] || {}).c || 0);
    days[k] = { a, c: clamp(c, 0, a) };
  });
  const total = { a: 0, c: 0 };
  Object.values(cards).forEach(x => { total.a += x.a || 0; total.c += x.c || 0; });
  return { cards, days, total };
}

/* ---------- 同步 ---------- */
function cloudPayload() {
  return { v: 1, cards: PH.cards, days: PH.days, total: PH.total, updatedAt: Date.now() };
}

async function cloudPush(silent) {
  if (!cloudClient || !CLOUD.user) return false;
  if (!silent) CLOUD.status = 'syncing';
  try {
    const { error } = await cloudClient.database.rpc('e118_save_progress', { p_data: cloudPayload() });
    if (error) throw error;
    CLOUD.status = 'synced'; CLOUD.lastAt = Date.now(); CLOUD.error = '';
    renderCloudBits();
    return true;
  } catch (e) {
    CLOUD.status = 'error';
    CLOUD.error = (e && e.message) || '同步失败';
    CLOUD.pending = 1;
    renderCloudBits();
    return false;
  }
}

function markCloudSynced() {
  CLOUD.status = 'synced';
  CLOUD.lastAt = Date.now();
  CLOUD.error = '';
  CLOUD.pending = 0;
}

async function cloudSync(initial) {
  if (!CLOUD.ready) { cloudBoot(); return false; }
  if (!CLOUD.user) { CLOUD.status = 'anon'; renderCloudBits(); return false; }
  if (CLOUD.busy) return false;
  CLOUD.busy = true;
  CLOUD.status = 'syncing';
  renderCloudBits();
  let ok = false;
  try {
    const { data, error } = await cloudClient.database.from('e118_progress').select('data, updated_at').maybeSingle();
    if (error) throw error;
    if (data && data.data && data.data.cards) {
      const merged = mergeProgress(data.data, { cards: PH.cards, days: PH.days });
      PH.cards = merged.cards;
      PH.days = merged.days;
      PH.total = merged.total;
      saveProgress();
    }
    // 无论首次还是手动，都把合并后的结果写回云端；失败时保留错误状态
    ok = await cloudPush(true);
    if (ok) markCloudSynced();
  } catch (e) {
    CLOUD.status = 'error';
    CLOUD.error = (e && e.message) || '同步失败';
    ok = false;
  } finally {
    CLOUD.busy = false;
    renderCloudBits();
  }
  return ok;
}

function cloudTouch() {
  if (!CLOUD.user) return;
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => { cloudPush(true); }, 1600);
}

function cloudStatusText() {
  if (!CLOUD.enabled) return location.protocol === 'file:' ? '本地文件版' : '云服务不可用';
  if (!CLOUD.ready) return '未初始化';
  if (!CLOUD.user) return '未登录';
  if (CLOUD.status === 'syncing') return '同步中…';
  if (CLOUD.status === 'error') return '同步失败';
  return CLOUD.lastAt ? '已同步 · ' + tsLabel(CLOUD.lastAt) : '已登录';
}

function cloudUserLabel() {
  const u = CLOUD.user || {};
  return u.name || u.nickname || (u.phone ? String(u.phone).replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : '') || (u.email || '已登录');
}

function renderCloudBits() {
  const chip = document.getElementById('cloudChip');
  if (chip) {
    chip.hidden = false;
    chip.textContent = CLOUD.user ? '云端' : '登录';
    chip.className = 'chip sm ' + (CLOUD.user ? (CLOUD.status === 'error' ? 'chip-bad' : 'chip-ok') : '');
    chip.title = '云同步：' + cloudStatusText();
  }
  const host = document.getElementById('cloudCard');
  if (host) host.innerHTML = cloudCardHTML();
}

function cloudCardHTML() {
  if (!CLOUD.enabled) {
    return `<p class="small muted">当前是本地文件版，进度只保存在这台设备。打开发布链接（https://…）后可登录并跨设备同步。</p>`;
  }
  const dot = CLOUD.status === 'error' ? 'bad' : CLOUD.user ? 'ok' : '';
  return `
    <div class="row wrap" style="margin-bottom:10px">
      <span class="dot ${dot}"></span>
      <b style="font-size:13.5px">${CLOUD.user ? esc(cloudUserLabel()) : '未登录'}</b>
      <span class="chip sm">${esc(cloudStatusText())}</span>
      ${CLOUD.pending ? '<span class="chip sm chip-warn">有改动待上传</span>' : ''}
    </div>
    ${CLOUD.error ? `<p class="tiny" style="color:var(--bad);margin-bottom:8px">${esc(CLOUD.error)}</p>` : ''}
    <div class="row wrap">
      ${CLOUD.user
      ? `<button class="btn btn-soft btn-sm" data-act="cloudSyncNow">立即同步</button>
           <button class="btn btn-ghost btn-sm" data-act="cloudLogout">退出登录</button>`
      : `<button class="btn btn-primary btn-sm" data-act="cloudLoginWechat">微信登录</button>
           <button class="btn btn-ghost btn-sm" data-act="cloudOpenLogin">手机号登录</button>`}
    </div>
    <p class="tiny muted" style="margin-top:9px">登录后，答题进度、错题标记与每日统计在手机和电脑间合并同步；题库本身随应用发布，不占用云端空间。</p>`;
}

/* ---------- 登录面板 ---------- */
function openCloudSheet() {
  $('#sheetTitle').textContent = '云同步';
  $('#sheetFoot').hidden = true;
  if (!CLOUD.enabled) {
    $('#sheetBody').innerHTML = `<div class="empty"><b>本地文件版不支持云同步</b>用发布链接打开即可登录；数据仍保存在本机浏览器。</div>`;
  } else if (CLOUD.user) {
    $('#sheetBody').innerHTML = `
      <div class="row wrap" style="margin-bottom:12px">
        <span class="chip chip-ok">已登录</span>
        <b>${esc(cloudUserLabel())}</b>
      </div>
      <dl class="kv" style="text-align:left">
        <dt>同步状态</dt><dd style="text-align:left">${esc(cloudStatusText())}</dd>
        <dt>本次同步</dt><dd style="text-align:left">${CLOUD.lastAt ? new Date(CLOUD.lastAt).toLocaleString('zh-CN') : '—'}</dd>
        <dt>本机进度</dt><dd style="text-align:left">${Object.keys(PH.cards).length} 条记录 · 累计作答 ${PH.total.a} 次</dd>
      </dl>
      <div class="row wrap" style="margin-top:14px">
        <button class="btn btn-primary btn-sm" data-act="cloudSyncNow">立即同步</button>
        <button class="btn btn-ghost btn-sm" data-act="cloudLogout">退出登录</button>
      </div>
      <p class="tiny muted" style="margin-top:12px">退出后本机进度保留，只是不再与云端合并。</p>`;
  } else {
    $('#sheetBody').innerHTML = `
      <p class="small" style="margin-bottom:14px">登录后，答题进度与错题标记会在手机、电脑之间自动合并。未登录也可正常刷题，数据留在本机。</p>
      <button class="btn btn-primary btn-block" data-act="cloudLoginWechat">微信扫码 / 一键登录</button>
      <div class="divider"></div>
      <label class="tiny muted" for="cloudPhone">手机号登录</label>
      <div class="row" style="margin-top:6px;gap:8px">
        <input type="text" id="cloudPhone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" style="flex:1">
        <button class="btn btn-ghost btn-sm" data-act="cloudSendCode">获取验证码</button>
      </div>
      <div class="row" style="margin-top:8px;gap:8px">
        <input type="text" id="cloudCode" inputmode="numeric" maxlength="8" placeholder="短信验证码" style="flex:1">
        <button class="btn btn-primary btn-sm" data-act="cloudVerifyCode">登录</button>
      </div>
      <p class="tiny muted" style="margin-top:12px">未注册手机号验证后自动创建账号，无需设置密码。</p>
      <p class="tiny muted" id="cloudMsg" style="margin-top:6px"></p>`;
  }
  $('#sheet').hidden = false;
  $('#scrim').hidden = false;
  document.body.style.overflow = 'hidden';
}
