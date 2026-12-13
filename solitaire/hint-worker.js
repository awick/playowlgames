/* Runs the solver for hints off the main thread, so a long search never freezes the game. */
importScripts('engine.js?v=2');
onmessage = e => {
  const { id, pos, draw, maxNodes, maxMs } = e.data;
  postMessage({ id, r: OwlSolitaire.solve(pos, draw, maxNodes, maxMs) });
};
