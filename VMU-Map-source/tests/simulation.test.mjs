import test from "node:test";
import assert from "node:assert/strict";
import { createPlayback } from "../public/js/simulation.js";
function fixture() {
  let task,
    cancelled = 0;
  const seen = [],
    states = [];
  const player = createPlayback({
    onFrame: (frame, state) => seen.push([frame, state.index]),
    onState: (s) => states.push(s),
    schedule: (fn) => {
      task = fn;
      return 1;
    },
    cancel: () => {
      task = null;
      cancelled++;
    },
  });
  return {
    player,
    seen,
    states,
    run: () => {
      const fn = task;
      task = null;
      fn?.();
    },
    pending: () => Boolean(task),
    cancelled: () => cancelled,
  };
}
test("playback supports stepping, seeking, restarting, and stopping at the end", () => {
  const f = fixture();
  f.player.load(["a", "b", "c"]);
  f.player.next();
  assert.deepEqual(f.seen.at(-1), ["a", 0]);
  f.player.play();
  assert.deepEqual(f.seen.at(-1), ["b", 1]);
  assert.ok(f.pending());
  f.run();
  assert.deepEqual(f.seen.at(-1), ["c", 2]);
  assert.equal(f.states.at(-1).playing, false);
  assert.equal(f.pending(), false);
  f.player.seek(99);
  assert.equal(f.seen.at(-1)[1], 2);
  f.player.restart();
  assert.equal(f.seen.at(-1)[1], 0);
  f.player.play();
  f.player.pause();
  assert.equal(f.pending(), false);
  assert.equal(f.states.at(-1).playing, false);
});
test("clearing or replacing a route cancels pending animation and prevents stale frames", () => {
  const f = fixture();
  f.player.load([1, 2, 3]);
  f.player.play();
  assert.ok(f.pending());
  f.player.clear();
  assert.equal(f.pending(), false);
  assert.equal(f.states.at(-1).total, 0);
  const count = f.seen.length;
  f.player.next();
  f.player.play();
  assert.equal(f.seen.length, count);
  f.player.load(["new"]);
  f.player.play();
  assert.deepEqual(f.seen.at(-1), ["new", 0]);
  assert.equal(f.states.at(-1).playing, false);
});
