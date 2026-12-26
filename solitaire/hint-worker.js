/* Runs the solver off the main thread, so a long search never freezes the game. The
   search itself is look() in engine.js: with `sure`, a "can't win" from the quick search
   is checked again with the full search, so it's only reported when it's certain. With
   `avoid` (hints), it first looks for a win that doesn't go back through those earlier
   positions. `goal` (the latest winning line) and `first` (one from the start of the
   deal, sent back once found) are lines to follow. */
importScripts('engine.js?v=7');
onmessage = e => postMessage({ id: e.data.id, r: OwlSolitaire.look(e.data) });
