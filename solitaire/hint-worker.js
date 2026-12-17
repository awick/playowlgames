/* Runs the solver off the main thread, so a long search never freezes the game.
   With `sure`, a "can't win" from the quick search is checked again with the full
   search, so it's only reported when it's certain. With `avoid` (hints), it first
   looks for a win that doesn't go back through those earlier positions. */
importScripts('engine.js?v=4');
onmessage = e => {
  const { id, pos, draw, maxNodes, maxMs, sure, avoid } = e.data;
  const t = Date.now();
  let r = avoid && avoid.length ? OwlSolitaire.solve(pos, draw, maxNodes, maxMs && maxMs / 2, false, avoid) : null;
  if (!r || !r.solved) r = OwlSolitaire.solve(pos, draw, maxNodes, maxMs && Math.max(1000, maxMs - (Date.now() - t)));
  if (sure && r.solved === false) r = OwlSolitaire.solve(pos, draw, maxNodes, maxMs && Math.max(1000, maxMs - (Date.now() - t)), true);
  postMessage({ id, r });
};
