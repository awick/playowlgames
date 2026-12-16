// The Owl Games header (see ../og.css). On owldefensegame.com the owl button goes to
// playowlgames.com. A game that would lose a run in progress by leaving sets
// window.ogBusy to a function that returns true (or the question to ask) while it
// would, and then the header asks first.
// The ? button opens the game's help, kept in a <template id="ogHelp"> in its page, in a
// popup, with a Reload link at the bottom (or, with no template, calls window.ogHelp, the
// game's own How to play). A game that should stop while it's open sets window.ogPause; keys don't reach
// the game while it's open, and Escape closes it.
(() => {
  if (location.hostname.endsWith('owldefensegame.com')) {
    for (const a of document.querySelectorAll('.og-home')) a.href = 'https://playowlgames.com/';
  }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('.og a');
    const busy = a && typeof window.ogBusy === 'function' && window.ogBusy();
    if (!busy) return;
    if (!confirm(typeof busy === 'string' ? busy : 'Leave this game? The one you are playing will end.')) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // the game's name never shows cut off: if it doesn't fit, it gets smaller, then goes
  // (the ? help still has a Reload link)
  const og = document.querySelector('.og'), name = og && og.querySelector('.og-game');
  const cut = () => name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1;
  const fit = () => {
    if (!name) return;
    og.classList.remove('og-small', 'og-noname');
    if (getComputedStyle(name).display === 'none' || !name.offsetParent) return;
    if (cut()) og.classList.add('og-small');
    if (cut()) og.classList.add('og-noname');
  };
  fit();
  window.addEventListener('resize', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  const tpl = document.getElementById('ogHelp'), btn = document.querySelector('.og-help');
  // a game with its own How to play screen sets window.ogHelp to open it instead
  if (btn && !tpl) btn.addEventListener('click', () => { if (typeof window.ogHelp === 'function') window.ogHelp(); });
  if (tpl && btn) {
    let dlg = null, held = 0, openedAt = 0;
    // how long the help has been open in all, so a game timing an answer can leave that out
    window.ogHeld = () => held + (dlg && dlg.open ? performance.now() - openedAt : 0);
    btn.addEventListener('click', () => {
      if (typeof window.ogPause === 'function') window.ogPause();
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.className = 'og-dlg';
        dlg.innerHTML = '<div class="og-dlg-in"><button class="og-x" type="button" aria-label="Close">×</button></div>';
        const inner = dlg.firstChild;
        inner.appendChild(tpl.content.cloneNode(true));
        const h = inner.querySelector('h2');
        if (h) { h.id = 'ogHelpTitle'; dlg.setAttribute('aria-labelledby', 'ogHelpTitle'); }
        // the same reload as the game's name, which phones hide in the tightest headers
        const game = document.querySelector('.og-game');
        inner.insertAdjacentHTML('beforeend', '<div class="og-dlg-end"><button class="og-done" type="button">Back to the game</button></div>');
        if (game) {
          const a = document.createElement('a');
          a.className = 'og-reload'; a.href = game.getAttribute('href') || './'; a.textContent = `Reload ${game.textContent.trim()}`;
          // exactly what clicking the name does (the game's own save, the leave-the-game question)
          a.addEventListener('click', e => { e.preventDefault(); dlg.close(); game.click(); });
          inner.lastChild.appendChild(a);
        }
        // a tap outside the box (on the dimmed backdrop, which is the dialog itself) closes it too
        dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('.og-x, .og-done')) dlg.close(); });
        dlg.addEventListener('close', () => { held += performance.now() - openedAt; });
        document.body.appendChild(dlg);
      }
      dlg.showModal(); openedAt = performance.now();
      dlg.scrollTop = 0;
    });
    const hold = e => {
      if (!dlg || !dlg.open) return;
      e.stopImmediatePropagation();
      if (e.type === 'keydown' && e.key === 'Escape') { e.preventDefault(); dlg.close(); }
    };
    window.addEventListener('keydown', hold, true);
    window.addEventListener('keyup', hold, true);
  }
})();
