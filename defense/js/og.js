// The Owl Games header (see ../og.css). On owldefensegame.com the owl button goes to
// playowlgames.com. A game that would lose a run in progress by leaving sets
// window.ogBusy to a function that returns true (or the question to ask) while it
// would, and then the header asks first.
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
})();
