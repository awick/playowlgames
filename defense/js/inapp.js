// A small banner for in-app browsers (Messenger, Facebook, Instagram, ...).
// Their browsers can't go full screen and keep their own bar on top, so offer
// a one-tap way into the phone's real browser. Shared by every Owl game; it
// lives in defense/js/ so the same path works on owldefensegame.com too.
// ?inapp=android or ?inapp=ios shows it in any browser, for testing.
(() => {
  const KEY = 'owlgames.inappDismissed';
  const ua = navigator.userAgent || '';
  const force = (location.search.match(/[?&]inapp=(android|ios)\b/) || [])[1];
  const app = force ? 'Messenger'
    : /FB_IAB\/(MESSENGER|Orca)|FBAN\/Messenger|MessengerForiOS|\bMessenger\b/i.test(ua) ? 'Messenger'
    : /FBAN|FBAV|FB_IAB|FBIOS/.test(ua) ? 'Facebook'
    : /Instagram/.test(ua) ? 'Instagram'
    : /Snapchat/.test(ua) ? 'Snapchat'
    : /musical_ly|BytedanceWebview|TikTok/i.test(ua) ? 'TikTok'
    : /\bLine\//.test(ua) ? 'LINE'
    : null;
  if (!app) return;
  try { if (!force && localStorage.getItem(KEY) === '1') return; } catch (e) { /* storage blocked */ }
  const ios = force ? force === 'ios' : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = force ? force === 'android' : /Android/.test(ua);
  const href = location.host + location.pathname + location.search.replace(/[?&]inapp=(android|ios)\b/, '').replace(/^&/, '?'); // no #hash: the intent URL uses one
  const open = android
    ? { label: 'Open in Chrome', url: `intent://${href}#Intent;scheme=https;package=com.android.chrome;end` }
    : ios ? { label: 'Open in Safari', url: `x-safari-https://${href}` } : null;

  const css = document.createElement('style');
  css.textContent = `
    .owl-inapp { position: fixed; z-index: 2147483000; left: 0; right: 0; top: 0;
      padding: calc(6px + env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right, 0px)) 6px max(10px, env(safe-area-inset-left, 0px));
      display: flex; align-items: center; gap: 10px;
      background: #111c33; border-bottom: 1px solid #22304f; box-shadow: 0 4px 18px rgba(0,0,0,0.45);
      color: #e2e8f0; font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .owl-inapp .msg { flex: 1 1 auto; min-width: 0; }
    .owl-inapp .msg b { color: #fde68a; }
    .owl-inapp .hint { display: none; color: #94a3b8; }
    .owl-inapp.tried .hint { display: inline; }
    .owl-inapp .go { font: inherit; font-weight: 700; color: #04201c; background: #2dd4bf; border: 0; border-radius: 8px; padding: 7px 12px; cursor: pointer; white-space: nowrap; }
    .owl-inapp .x { font: inherit; font-size: 18px; line-height: 1; color: #94a3b8; background: none; border: 0; padding: 6px 4px; margin-right: -4px; cursor: pointer; flex: none; }
  `;
  const bar = document.createElement('div');
  bar.className = 'owl-inapp';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Open in your browser');
  const how = `tap the <b>⋯</b> menu in ${app}'s bar, then <b>Open in browser</b>.`;
  bar.innerHTML = `<span class="msg">${app} can't go full screen. ${open ? 'For more room, open the game in your browser.' : `For more room, ${how}`}`
    + (open ? ` <span class="hint">Nothing happened? Then ${how}</span>` : '') + '</span>'
    + (open ? `<button class="go" type="button">${open.label}</button>` : '')
    + '<button class="x" type="button" aria-label="Dismiss">✕</button>';
  const go = bar.querySelector('.go');
  if (go) go.onclick = () => {
    location.href = open.url;
    // if we're still here a moment later, the app blocked it: show the manual way
    setTimeout(() => { if (!document.hidden) bar.classList.add('tried'); }, 1500);
  };
  bar.querySelector('.x').onclick = () => {
    bar.remove();
    try { localStorage.setItem(KEY, '1'); } catch (e) { /* storage blocked */ }
  };
  const show = () => { document.head.appendChild(css); document.body.appendChild(bar); };
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
})();
