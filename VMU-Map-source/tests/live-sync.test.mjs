import test from "node:test";
import assert from "node:assert/strict";
import { createLiveSync } from "../public/js/live-sync.js";

function setup(overrides = {}) {
  let change, status, poll, removed = false;
  const snapshots = [], states = [];
  let current = { revision: "one", data: {} };
  const sync = createLiveSync({
    revision: "one",
    load: async () => current,
    subscribe: (c, s) => { change = c; status = s; return () => { removed = true; }; },
    onData: (snapshot) => { snapshots.push(snapshot); },
    onState: (state) => states.push(state),
    schedule: (fn) => { poll = fn; return 1; },
    cancel: () => { poll = null; },
    ...overrides,
  });
  return { sync, change: () => change(), status: (s) => status(s), poll: () => poll(), set: (v) => { current = v; }, snapshots, states, removed: () => removed };
}

test("realtime invalidates changed revisions and reconnect catches missed updates", async () => {
  const h = setup();
  h.status("SUBSCRIBED");
  await h.sync.refresh();
  assert.equal(h.snapshots.length, 0);
  h.set({ revision: "two", data: { changed: true } });
  h.change();
  await h.sync.refresh();
  assert.equal(h.snapshots.length, 1);
  h.status("CHANNEL_ERROR");
  h.set({ revision: "three", data: {} });
  h.status("SUBSCRIBED");
  await h.sync.refresh();
  assert.equal(h.snapshots.at(-1).revision, "three");
  h.sync.stop();
  assert.ok(h.removed());
});

test("fallback polling detects missed events and preserves dirty drafts", async () => {
  let dirty = true;
  const applied = [];
  const h = setup({ onData: (s) => { if (dirty) return false; applied.push(s); } });
  h.set({ revision: "two", data: {} });
  await h.poll();
  assert.equal(applied.length, 0);
  assert.equal(h.states.at(-1), "pending");
  dirty = false;
  await h.poll();
  assert.equal(applied[0].revision, "two");
  h.sync.stop();
});

test("serializes reloads and cannot apply data after cleanup", async () => {
  let resolve;
  let count = 0;
  const h = setup({ load: () => { count++; return new Promise((r) => { resolve = r; }); } });
  const pending = h.sync.refresh();
  h.change();
  h.change();
  assert.equal(count, 1);
  h.sync.stop();
  resolve({ revision: "two", data: {} });
  await pending;
  assert.equal(h.snapshots.length, 0);
});

test("retries a transient load failure without losing the revision", async () => {
  let fails = true;
  const h = setup({ load: async () => { if (fails) throw Error("offline"); return { revision: "two", data: {} }; } });
  await h.sync.refresh();
  assert.equal(h.states.at(-1), "error");
  fails = false;
  await h.poll();
  assert.equal(h.snapshots[0].revision, "two");
  h.sync.stop();
});

test("keeps fallback polling when the realtime client cannot initialize", async () => {
  const h = setup({ subscribe: () => { throw Error("SDK unavailable"); } });
  assert.equal(h.states[0], "fallback");
  h.set({ revision: "two", data: {} });
  await h.poll();
  assert.equal(h.snapshots[0].revision, "two");
  h.sync.stop();
});
