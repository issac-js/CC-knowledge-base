/* Optional same-origin manifest. A reload is allowed only after checked draft writes. */
const BUILD_ID = '__BUILD_ID__';
const BUILD_SIZE = Number('@@SZ0000000000@@'.slice(4, 14));
const UPDATE_DRAFT_STORAGE='e118.update-drafts.v1';
const UPDATE_STATE={checking:false,updating:false,last:0,pending:null,dismissed:null,dismissedAt:0};
let updateDraftCopy=null;

function updateManifestURL(now=Date.now()) {
  const current=new URL(location.href),url=new URL('version.json',current);
  url.search=current.search;url.hash='';url.searchParams.delete('v');url.searchParams.set('_',String(now));
  return url;
}
function validUpdateManifest(raw) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.version!=='string'||raw.version.length>64||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(raw.version)||typeof raw.buildId!=='string'||!/^[0-9a-f]{16}$/.test(raw.buildId))return null;
  return {version:raw.version,buildId:raw.buildId};
}
async function fetchUpdateManifest() {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try {
    const res=await fetch(updateManifestURL().toString(),{cache:'no-store',credentials:'same-origin',redirect:'error',signal:controller.signal});
    if(!res.ok||/text\/html/i.test(res.headers.get('content-type')||'')||Number(res.headers.get('content-length'))>16384){await res.body?.cancel();return null;}
    const reader=res.body?.getReader();let bytes;
    if(reader){
      const chunks=[];let size=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return null;}chunks.push(value);}}
      finally{reader.releaseLock();}
      bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    }else{const text=await res.text();if(text.length>16384)return null;bytes=new TextEncoder().encode(text);if(bytes.byteLength>16384)return null;}
    return validUpdateManifest(JSON.parse(new TextDecoder().decode(bytes)));
  }catch(e){return null;}finally{clearTimeout(timer);}
}
function updateMessage(text) {const node=document.getElementById('updateMessage');if(node)node.textContent=text;}
function showUpdateBanner(manifest) {
  UPDATE_STATE.pending=manifest;
  if(UPDATE_STATE.dismissed===manifest.buildId&&Date.now()-UPDATE_STATE.dismissedAt<30*60*1000)return;
  let bar=document.getElementById('updateBar');
  if(!bar){
    bar=document.createElement('section');bar.id='updateBar';bar.className='app-update';bar.setAttribute('role','status');bar.setAttribute('aria-live','polite');
    bar.innerHTML='<span id="updateMessage"></span><div class="row wrap"><button class="btn btn-primary btn-sm" type="button" id="updateNow">保存草稿并更新</button><button class="btn btn-ghost btn-sm" type="button" id="updateLater">稍后</button><button class="btn btn-ghost btn-sm" type="button" data-act="updateExportDrafts" id="updateExport" data-current-drafts="true" hidden>导出当前草稿</button></div>';
    bar.querySelector('#updateNow').onclick=applyAppUpdate;
    bar.querySelector('#updateLater').onclick=()=>{if(UPDATE_STATE.updating)return;UPDATE_STATE.dismissed=UPDATE_STATE.pending?.buildId;UPDATE_STATE.dismissedAt=Date.now();bar.remove();};
    document.body.appendChild(bar);
  }
  updateMessage('有新版本 '+manifest.version+' 可用，更新前会先保存草稿。');
}
async function checkAppUpdate() {
  if(location.protocol==='file:'||navigator.onLine===false||document.visibilityState==='hidden'||UPDATE_STATE.checking||UPDATE_STATE.updating)return;
  const now=Date.now();if(now-UPDATE_STATE.last<5*60*1000)return;
  UPDATE_STATE.last=now;UPDATE_STATE.checking=true;
  try {
    const manifest=await fetchUpdateManifest();if(!manifest)return;
    if(manifest.buildId!==BUILD_ID)showUpdateBanner(manifest);
    else{UPDATE_STATE.pending=null;document.getElementById('updateBar')?.remove();}
  }catch(e){/* No reliable version information: stay on the current page. */}
  finally{UPDATE_STATE.checking=false;}
}

function captureUpdateState() {
  const plan={main:SES?structuredClone(SES):null,quick:quickState?structuredClone(quickState):null,scenario:scenarioState?structuredClone(scenarioState):null,arena:null};
  const field=id=>document.getElementById(id),value=id=>field(id)?.value;
  plan.search=value('srQ')??SRCH.draft??SRCH.q;
  plan.question=value('qaQ')??QA.draft;
  if(plan.main){
    const id=plan.main.ids[plan.main.idx];plan.main.drafts||={};
    if(value('answerBox')!==undefined&&id&&!plan.main.results[id])plan.main.drafts[id]=value('answerBox');
    const attempt=plan.main.results[id]?.attemptId;
    if(value('correctionBox')!==undefined&&attempt){plan.main.correctionDrafts||={};plan.main.correctionDrafts[attempt]=value('correctionBox');}
  }
  if(plan.quick){
    if(document.getElementById('quickDialog')?.open&&!plan.quick.answers[plan.quick.idx])plan.quick.selected=Array.from(document.querySelectorAll('input[name="quickChoice"]:checked')).map(x=>x.value);
    plan.quick=quickSanitizeSession(plan.quick);
  }
  if(plan.scenario){if(value('scenarioAnswer')!==undefined)plan.scenario.draft=value('scenarioAnswer');if(value('scenarioRetryBox')!==undefined)plan.scenario.retry=value('scenarioRetryBox');}
  const arena=arenaRead();
  if(arena.session){
    plan.arena=arenaCaptureDraft(arena);const s=plan.arena.session;
    if(document.querySelector('input[name="arenaChoice"]')&&!s.answers[s.idx])s.selected=Array.from(document.querySelectorAll('input[name="arenaChoice"]:checked')).map(x=>x.value);
    sanitizeArena(plan.arena);
  }
  return plan;
}
function snapshotUpdateDrafts(plan) {
  const entries=[],item=id=>BANK?.items?.find(i=>i.id===id),add=(kind,id,question,answer)=>entries.push({kind,itemId:id||null,question:String(question||''),...answer});
  if(plan.main){
    for(const [id,text] of Object.entries(plan.main.drafts||{}))if(typeof text==='string'&&text)add('主刷题',id,item(id)?.question,{text});
    for(const [attemptId,text] of Object.entries(plan.main.correctionDrafts||{}))if(typeof text==='string'&&text){const a=attemptById(attemptId);add('订正草稿',a?.itemId,item(a?.itemId)?.question,{text,attemptId});}
  }
  if(plan.quick){
    const pool=new Map(quickPool().map(q=>[q.id,q]));
    plan.quick.ids.forEach((id,i)=>{const submitted=plan.quick.answers[i],picks=submitted?.picks||(i===plan.quick.idx?plan.quick.selected:[]);if(!picks.length)return;const q=pool.get(id);add('快练',q?.originItemId,q?.question,{picks,options:q?.options.map(o=>({id:o.id,text:o.text}))||[],firstSubmitted:!!submitted});});
  }
  if(plan.scenario){const s=plan.scenario,q=SCENARIOS[s.idx];if(s.draft)add('情境草稿',q.id,q.question,{text:s.draft});if(s.retry)add('情境重答',q.id,q.question,{text:s.retry});}
  if(plan.arena){
    const s=plan.arena.session;
    s.tasks.forEach((t,i)=>{const a=s.answers[i],text=a?.text||(i===s.idx?s.draft:''),picks=a?.picks||(i===s.idx?s.selected:[]);if(!text&&!picks.length&&!a?.note)return;add('练习场',t.q.originItemId,t.q.question,{text,picks,note:a?.note||'',firstSubmitted:!!a,options:t.q.options.map(o=>({id:o.id,text:o.text}))});});
  }
  if(plan.search?.trim())add('普通检索',null,'',{text:plan.search});
  if(plan.question?.trim())add('AI 问答',null,'',{text:plan.question});
  return {v:1,appVersion:APP_VERSION,capturedAt:new Date().toISOString(),entries};
}
function flushDraftsBeforeUpdate() {
  const plan=captureUpdateState();updateDraftCopy=snapshotUpdateDrafts(plan);
  if(storageBlocked)throw Error('本机记录需要修复，已停止更新。请先导出备份。');
  if(updateDraftCopy.entries.length){
    const raw=JSON.stringify(updateDraftCopy);if(raw.length>1000000)throw Error('草稿副本过大，请先导出当前草稿并完成本轮，再更新。');
    sessionStorage.setItem(UPDATE_DRAFT_STORAGE,raw);
    if(sessionStorage.getItem(UPDATE_DRAFT_STORAGE)!==raw)throw Error('更新前草稿副本未能保存。');
  }
  if(plan.main){SES=plan.main;clearTimeout(window.__draftT);if(!saveSession())throw Error('主刷题草稿未能保存。');}
  if(plan.quick){quickState=plan.quick;if(!quickPersist())throw Error('快练暂存未能保存。');}
  if(plan.scenario){scenarioState=plan.scenario;if(!saveScenario())throw Error('情境草稿未能保存。');}
  if(plan.arena)arenaWrite(plan.arena);
  return true;
}
async function applyAppUpdate() {
  if(UPDATE_STATE.updating)return;UPDATE_STATE.updating=true;
  const now=document.getElementById('updateNow'),later=document.getElementById('updateLater');if(now)now.disabled=true;if(later)later.disabled=true;
  try {
    if(navigator.onLine===false)throw Error('当前离线，已保留此页，请联网后重试。');
    updateMessage('正在确认版本，请稍候…');
    const manifest=await fetchUpdateManifest();if(!manifest)throw Error('暂时无法确认新版本，当前页面未刷新，请稍后重试。');
    if(manifest.buildId===BUILD_ID){UPDATE_STATE.pending=null;document.getElementById('updateBar')?.remove();return;}
    // No await between the synchronous capture/write checks and navigation.
    flushDraftsBeforeUpdate();
    const url=new URL(location.href);url.searchParams.set('v',manifest.buildId);url.searchParams.set('_',String(Date.now()));location.replace(url.toString());
  }catch(e){
    updateMessage((e?.message||'草稿未能保存。')+' 当前页面已保留；可导出草稿后重试。');
    const exportButton=document.getElementById('updateExport');if(exportButton)exportButton.hidden=false;
  }finally{UPDATE_STATE.updating=false;if(now)now.disabled=false;if(later)later.disabled=false;}
}
function readStoredUpdateDrafts() {
  try{return sessionStorage.getItem(UPDATE_DRAFT_STORAGE);}catch(e){return null;}
}
function updateRecoveryHTML() {
  let exists=false;try{exists=!!readStoredUpdateDrafts();}catch(e){/* main backup remains available */}
  if(!exists&&!updateDraftCopy?.entries.length)return '';
  return '<section class="card"><h2>更新前草稿副本</h2><p class="small muted">可导出更新前的练习和检索草稿。副本暂存在当前标签页，关闭标签页会清除。完整学习记录请用上方的备份入口导出。</p><div class="row wrap"><button class="btn btn-soft btn-sm" data-act="updateExportDrafts">导出草稿副本</button><button class="btn btn-ghost btn-sm" data-act="updateClearDrafts">清除副本</button></div></section>';
}
function clearUpdateDraftCopy() {
  try{sessionStorage.removeItem(UPDATE_DRAFT_STORAGE);updateDraftCopy=null;return true;}catch(e){return false;}
}
function updateDraftAction(act) {
  if(!['updateExportDrafts','updateClearDrafts'].includes(act.dataset.act))return false;
  try{
    if(act.dataset.act==='updateExportDrafts'){
      let raw;
      if(act.dataset.currentDrafts==='true'){const copy=snapshotUpdateDrafts(captureUpdateState());raw=copy.entries.length?JSON.stringify(copy,null,1):updateDraftCopy?.entries.length?JSON.stringify(updateDraftCopy,null,1):readStoredUpdateDrafts();}
      else raw=readStoredUpdateDrafts()||(updateDraftCopy?.entries.length?JSON.stringify(updateDraftCopy,null,1):null);
      if(!raw)throw Error('没有待导出的草稿副本。');
      download(new Blob([raw],{type:'application/json'}),`E118更新前草稿-${fileStamp()}.json`);
    }else{if(!confirm('清除当前标签页的更新前草稿副本？主学习记录不变。'))return true;if(!clearUpdateDraftCopy())throw Error('草稿副本未能清除，请稍后重试。');render();}
  }catch(e){toast(e.message||'草稿副本操作失败，原页面保留。',4000);}
  return true;
}
(function updateWatch(){
  if(location.protocol==='file:')return;
  setTimeout(checkAppUpdate,3000);setInterval(checkAppUpdate,30*60*1000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkAppUpdate();});
})();
