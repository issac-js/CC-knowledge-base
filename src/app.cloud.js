/* ============================================================
   云同步层：WorkBuddy 云服务（登录 + 进度快照）
   - 仅线上（http/https）启用；本地 file:// 保持纯本机
   - 按完整内容基准检测冲突；服务端CAS拒绝过期写入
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
  pending: 0,
  handoff: false
};
let cloudClient = null;
let cloudPushTimer = null;
let cloudAutoQueued = false;
let cloudAuthWired = false;
let cloudAuthEpoch = 0;
const CLOUD_OWNER_STORAGE = LS.cloudOwner;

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

function cloudSetUser(user) {
  const changed = CLOUD.user?.id !== user?.id;
  CLOUD.user = user;
  if (!changed) return;
  cloudAuthEpoch++;
  clearTimeout(cloudPushTimer);
  cloudAutoQueued = false;
  CLOUD.status = user ? 'idle' : 'anon';
  CLOUD.error = '';
  CLOUD.pending = 0;
  CLOUD.lastAt = 0;
  CLOUD.handoff = false;
  qaResetAuth();
  qaReset();
  if (QA.tab === 'qa' && typeof currentView === 'function' && currentView() === 'search') render();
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
    cloudSetUser(cloudSessionUser(data));
    CLOUD.status = CLOUD.user ? 'synced' : 'anon';
    if (CLOUD.user) {
      cloudWireAuth();
      await cloudSync();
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
      if (event === 'SIGNED_OUT') { cloudSetUser(null); CLOUD.status = 'anon'; renderCloudBits(); }
      else if (session && session.user) { cloudSetUser(session.user); renderCloudBits(); }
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
  cloudSetUser(cloudSessionUser(data));
  CLOUD.status = CLOUD.user ? 'synced' : 'anon';
  cloudWireAuth();
  await cloudSync();
  return { ok: true };
}

async function cloudLogout() {
  try { await cloudClient.auth.signOut(); } catch (e) { /* 忽略 */ }
  cloudSetUser(null);CLOUD.status = 'anon'; CLOUD.lastAt = 0;
  renderCloudBits();
}

/* ---------- 合并 ---------- */
function stableJSON(value) {
  if(Array.isArray(value))return '['+value.map(stableJSON).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stableJSON(value[k])).join(',')+'}';
  return JSON.stringify(value);
}
function mergeCard(x,y) {
 if(!x)return y;if(!y)return x;
 if(stableJSON(x)!==stableJSON(y))throw new Error('记录冲突：请先备份，再选择保留哪份记录');
 return x;
}
function mergeProgress(remote,local) {
 const r=sanitizeProgress(remote),l=sanitizeProgress(local),cards={};
 for(const id of new Set([...Object.keys(r.cards),...Object.keys(l.cards)]))cards[id]=mergeCard(l.cards[id],r.cards[id]);
 if(Object.keys(r.days).length&&Object.keys(l.days).length&&stableJSON(r.days)!==stableJSON(l.days))throw new Error('每日统计冲突');
 const out=sanitizeProgress({cards,days:Object.keys(l.days).length?l.days:r.days});return out;
}
function cloudMetaKey(){return 'e118.sync.v2.'+CLOUD.user.id;}
function cloudMeta(){return loadJSON(cloudMetaKey(),{});}
function cloudPayload(){
 const out=sanitizeProgress(PH);if(!cloudMeta().includeLearning)delete out.learning;return out;
}
function normalizedCloud(raw){const out=sanitizeProgress(raw||{});if(!cloudMeta().includeLearning)delete out.learning;return out;}
async function cloudHash(value){const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stableJSON(value)));return Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('');}
function cloudConflict(handoff=false){
 CLOUD.handoff=handoff;
 CLOUD.status='conflict';
 CLOUD.error=handoff?'请确认要在当前账号使用哪份记录。若本机记录属于其他人，请先导出备份，再采用当前账号的云端记录。':'本机与云端记录不同，未覆盖任何一份。请先导出备份，再选择保留哪份。';
 return false;
}
async function cloudSyncSession(owner,epoch){
 const {data:session,error}=await cloudClient.auth.getSession();
 if(error)throw error;
 if(CLOUD.user?.id!==owner||cloudAuthEpoch!==epoch||session?.user?.id!==owner||!session.accessToken){
  throw new Error('同步期间账号已改变，请重新登录后重试');
 }
 return session;
}
function cloudWithSession(request,session){
 // Pin the token to this operation. The SDK otherwise reads the current session
 // when a request starts, which can change in another tab.
 return request.setHeader('Authorization','Bearer '+session.accessToken);
}
async function cloudPush(snapshot,expectedAt,session){
 const request=cloudClient.database.rpc('e118_save_progress_v2',{p_data:snapshot,p_expected_at:expectedAt});
 const {data,error}=await cloudWithSession(request,session);
 if(error)throw error;
 if(!data||!data.updated_at)throw new Error('同步服务未返回确认时间；请核对v2同步迁移');
}
async function cloudSync(choice){
 if(!CLOUD.ready){await cloudBoot();return false;}if(!CLOUD.user||CLOUD.busy)return false;
 CLOUD.busy=true;CLOUD.status='syncing';renderCloudBits();
 const owner=CLOUD.user.id,epoch=cloudAuthEpoch;
 const sameAccount=()=>CLOUD.user?.id===owner&&cloudAuthEpoch===epoch;
 let localChanged=false;
 try{
  if(storageBlocked)throw new Error('本机记录需要修复，请先导出备份');
  const local=cloudPayload(),start=stableJSON(local),meta=cloudMeta();
  const previousOwner=loadJSON(CLOUD_OWNER_STORAGE,null);
  let lastCheckedProgress;
  const checkLocal=()=>{
   if(!sameAccount())throw new Error('同步期间账号已改变，请重试');
   const storedOwner=loadJSON(CLOUD_OWNER_STORAGE,null);
   if(storageBlocked)throw new Error('本机记录需要修复，请先导出备份');
   if(storedOwner!==previousOwner)throw new Error('另一个标签页已更改本机记录的同步归属，请刷新本页');
   localChanged=stableJSON(cloudPayload())!==start;
   if(localChanged)throw new Error('同步期间本机记录已改变，请重试');
   const stored=localStorage.getItem(LS.progress);
   if(stored!==lastCheckedProgress){
    if((stored!==null||lastCheckedProgress!==undefined)&&stableJSON(sanitizeProgress(JSON.parse(stored)))!==stableJSON(sanitizeProgress(PH))){
     throw new Error('另一个标签页已更新本机记录，请刷新本页后再同步');
    }
    lastCheckedProgress=stored;
   }
  };
  const readSession=await cloudSyncSession(owner,epoch);
  checkLocal();
  const query=cloudClient.database.from('e118_progress').select('data, updated_at').eq('owner_id',owner);
  const {data:remote,error}=await cloudWithSession(query,readSession).maybeSingle();if(error)throw error;
  checkLocal();
  const localHash=await cloudHash(local),remoteData=normalizedCloud(remote&&remote.data),remoteHash=await cloudHash(remoteData);
  // On upgrade there may be no owner marker. A matching prior sync is enough
  // to recognize an existing device, otherwise confirm before sending local records.
  const hasLocal=Object.keys(PH.cards).length||Object.keys(PH.days).length||stableJSON(PH.learning)!==stableJSON(emptyLearning());
  const handoff=previousOwner!==null?previousOwner!==owner:!!hasLocal&&meta.baseHash!==localHash;
  if(handoff&&!choice)return cloudConflict(true);
  const session=await cloudSyncSession(owner,epoch);
  checkLocal();
  let next=local;
  if((remote&&localHash!==remoteHash)||(handoff&&choice==='remote')){
   if(choice==='remote'||(meta.baseHash===localHash && choice!=='local')){
    if((typeof currentView==='function'&&currentView()==='practice'&&SES)||scenarioState)throw new Error('请先退出练习，再采用云端记录');
    next=sanitizeProgress({...remoteData,learning:meta.includeLearning||handoff?remoteData.learning:PH.learning});
    commitStorage({[LS.progress]:next,[LS.session]:null,[LS.cloudOwner]:owner},'采用云端记录');PH=next;SES=null;
   }else if(choice!=='local' && meta.baseHash!==remoteHash){return cloudConflict();}
  }
  // No read-then-blind-write: the server compares the exact timestamp under a lock.
  if(next===local&&(!remote||localHash!==remoteHash))await cloudPush(!meta.includeLearning&&remote?.data?.learning?{...local,learning:remote.data.learning}:local,remote?remote.updated_at:null,session);
  const acknowledged=next===local?localHash:remoteHash;
  if(!sameAccount())throw new Error('账号已改变，请重试');
  if(!saveJSON(cloudMetaKey(),{...meta,baseHash:acknowledged}))throw new Error('同步基准未保存，请重试');
  if(next===local&&previousOwner!==owner&&!saveJSON(CLOUD_OWNER_STORAGE,owner))throw new Error('同步账号未在本机保存，请重试');
  CLOUD.status='synced';CLOUD.error='';CLOUD.handoff=false;CLOUD.lastAt=Date.now();CLOUD.pending=stableJSON(cloudPayload())===(next===local?start:stableJSON(normalizedCloud(next)))?0:1;
  return true;
 }catch(e){
  if(sameAccount()){CLOUD.status='error';CLOUD.error=e.message||'同步失败';CLOUD.pending=1;}
  return false;
 }finally{
  CLOUD.busy=false;
  const queued=cloudAutoQueued;cloudAutoQueued=false;
  if(queued && CLOUD.pending && CLOUD.user && (!sameAccount() || CLOUD.status==='synced' || (!choice && localChanged)))cloudTouch();
  renderCloudBits();
 }
}
function cloudTouch(){
 if(!CLOUD.user)return;CLOUD.pending=1;clearTimeout(cloudPushTimer);
 if(CLOUD.busy){cloudAutoQueued=true;return;}
  const owner=CLOUD.user.id,epoch=cloudAuthEpoch;
 cloudPushTimer=setTimeout(()=>{
  if(CLOUD.user?.id!==owner||cloudAuthEpoch!==epoch)return;
  if(CLOUD.busy){cloudAutoQueued=true;return;}
  return cloudSync();
 },1600);
}

function cloudStatusText() {
  if (!CLOUD.enabled) return location.protocol === 'file:' ? '本地文件版' : '云服务不可用';
  if (!CLOUD.ready) return '未初始化';
  if (!CLOUD.user) return '未登录';
  if (CLOUD.status === 'syncing') return '同步中…';
  if (CLOUD.status === 'conflict') return '记录有冲突';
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
    ${CLOUD.user ? `<div class="row wrap"><button class="btn btn-soft" data-act="cloudLearning">${cloudMeta().includeLearning?'关闭':'开启'}答案与订正同步</button>${CLOUD.status==='conflict'?'<button class="btn btn-ghost" data-act="cloudUseLocal">同步本机记录到当前账号</button><button class="btn btn-ghost" data-act="cloudUseRemote">使用当前账号的云端记录</button>':''}</div>` : ''}
    <div class="row wrap">
      ${CLOUD.user
      ? `<button class="btn btn-soft btn-sm" data-act="cloudSyncNow">立即同步</button>
           <button class="btn btn-ghost btn-sm" data-act="cloudLogout">退出登录</button>`
      : `<button class="btn btn-primary btn-sm" data-act="cloudLoginWechat">微信登录</button>
           <button class="btn btn-ghost btn-sm" data-act="cloudOpenLogin">手机号登录</button>`}
    </div>
    <p class="tiny muted" style="margin-top:9px">默认同步累计进度、标记与每日统计；首次答案、订正和排程仅在本机及完整备份中。单独开启后才会同步这些学习内容，请勿填写个人敏感信息。记录冲突时保留两份供选择。</p>`;
}

/* ---------- 登录面板 ---------- */
function openCloudSheet(opener) {
  $('#sheetTitle').textContent = '云同步';
  $('#sheetFoot').hidden = true;
  if (!CLOUD.enabled) {
    $('#sheetBody').innerHTML = `<div class="empty"><b>本地文件版不支持云同步</b>用发布链接打开即可登录；数据仍保存在本机浏览器。</div>`;
  } else if (CLOUD.user) {
    $('#sheetBody').innerHTML = cloudCardHTML() + `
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
      <p class="tiny muted" style="margin-top:12px">退出后本机进度保留，只是不再与云端核对同步。</p>`;
  } else {
    $('#sheetBody').innerHTML = `
      <p class="small" style="margin-bottom:14px">登录后，答题进度与错题标记会在手机、电脑之间核对同步。未登录也可正常刷题，数据留在本机。</p>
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
  sheetState.id = null;
  showSheet(opener);
}
