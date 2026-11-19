/* ============================================================
   版本检查：部署后检测到新构建时提示刷新（file:// 下自动跳过）
   ============================================================ */
const BUILD_ID = '__BUILD_ID__';
const BUILD_SIZE = Number('@@SZ0000000000@@'.slice(4, 14));

(function updateWatch() {
  if (location.protocol === 'file:') return;
  let checking = false, shown = false, last = 0;

  function banner(ver) {
    if (shown || document.getElementById('updateBar')) return;
    shown = true;
    const el = document.createElement('div');
    el.id = 'updateBar';
    el.setAttribute('role', 'status');
    el.innerHTML = `<span>有新版本${ver ? ' ' + esc(ver) : ''}可用</span>
      <button type="button" id="updateNow">立即更新</button>
      <button type="button" id="updateLater" aria-label="稍后">稍后</button>`;
    el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99;display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:14px;background:#57068c;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.28);font-size:14px;line-height:1.4';
    const b1 = el.querySelector('#updateNow'), b2 = el.querySelector('#updateLater');
    b1.style.cssText = 'margin-left:auto;background:#fff;color:#57068c;border:0;border-radius:9px;padding:7px 12px;font-weight:600';
    b2.style.cssText = 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,.55);border-radius:9px;padding:6px 10px';
    document.body.appendChild(el);
    b1.onclick = () => { const u = new URL(location.href); u.searchParams.set('v', String(Date.now())); location.replace(u.toString()); };
    b2.onclick = () => { el.remove(); shown = false; };
  }

  async function check() {
    if (checking) return;
    const now = Date.now();
    if (now - last < 5 * 60 * 1000) return;
    last = now; checking = true;
    try {
      /* 单文件托管不支持自定义响应头/额外文件，改用 HEAD 的 Content-Length 判断新构建 */
      const url = new URL(location.href); url.hash = ''; url.searchParams.set('_', String(now));
      const res = await fetch(url.toString(), { method: 'HEAD', cache: 'no-store' });
      if (!res.ok) return;
      const len = Number(res.headers.get('content-length'));
      if (len && BUILD_SIZE && len !== BUILD_SIZE) banner('');
    } catch (e) { /* 离线时忽略 */ }
    finally { checking = false; }
  }

  setTimeout(check, 3000);
  setInterval(check, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
})();
