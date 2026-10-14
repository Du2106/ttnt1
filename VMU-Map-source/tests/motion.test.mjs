import test from "node:test";
import assert from "node:assert/strict";
import { createProgressAnimation } from "../public/js/motion.js";

function setup() {
  let callback, cancelled = 0;
  const animator = createProgressAnimation({ now: () => 0, schedule: (fn) => { callback = fn; return 1; }, cancel: () => { cancelled++; } });
  return { animator, callback: () => callback, cancelled: () => cancelled };
}
test("motion interpolates monotonically to the endpoint with frame timestamps", () => {
  const h = setup(), values = [];
  h.animator.start(200, (n) => values.push(n));
  for (const time of [0, 50, 100, 150, 200]) h.callback()(time);
  assert.equal(values[0], 0);
  assert.equal(values.at(-1), 1);
  assert.ok(values.every((n, i) => i === 0 || n >= values[i - 1]));
  assert.ok(values.some((n) => n > 0 && n < 1));
});
test("stopping or replacing an animation cannot mutate the old route", () => {
  const h = setup(), old = [], next = [];
  h.animator.start(100, (n) => old.push(n));
  const stale = h.callback();
  h.animator.start(100, (n) => next.push(n));
  stale(80);
  assert.deepEqual(old, [0]);
  const active = h.callback();
  h.animator.stop();
  active(100);
  assert.deepEqual(next, [0]);
  assert.equal(h.cancelled(), 2);
});
test("reduced motion renders the endpoint without scheduling frames", () => {
  const h = setup(), values = [];
  h.animator.start(0, (n) => values.push(n));
  assert.deepEqual(values, [1]);
  assert.equal(h.callback(), undefined);
});
