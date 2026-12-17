/* Runs the solver off the main thread, so a long search never freezes the game.
   With `sure`, a "can't win" from the quick search is checked again with the full
   search, so it's only reported when it's certain. */
importScripts('engine.js?v=3');
onmessage = e => {
  const { id, pos, draw, maxNodes, maxMs, sure } = e.data;
  const t = Date.now();
  let r = OwlSolitaire.solve(pos, draw, maxNodes, maxMs);
  if (sure && r.solved === false) r = OwlSolitaire.solve(pos, draw, maxNodes, maxMs && Math.max(1000, maxMs - (Date.now() - t)), true);
  postMessage({ id, r });
};
