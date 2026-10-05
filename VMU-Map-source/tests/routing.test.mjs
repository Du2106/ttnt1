import test from "node:test";
import assert from "node:assert/strict";
import { data } from "./fixture.mjs";
import {
  prepareGraph,
  findRoute,
  nearestNode,
  haversine,
} from "../public/js/routing.js";
const graph = prepareGraph(data);
test("A* matches Dijkstra for every pair of test nodes", () => {
  for (const a of data.nodes)
    for (const b of data.nodes) {
      const result = findRoute(graph, a.id, b.id);
      const comparison = findRoute(graph, a.id, b.id, "dijkstra");
      assert.equal(result.totalDistance, comparison.totalDistance);
      assert.equal(result.path[0], a.id);
      assert.equal(result.path.at(-1), b.id);
      assert.equal(
        result.edges.reduce((sum, e) => sum + e.distance, 0),
        result.totalDistance,
      );
    }
});
test("honors blocked edges and one-way walking edges", () => {
  const g = prepareGraph({
    ...data,
    edges: [
      { ...data.edges[0], bidirectional: false },
      { ...data.edges[1], walkable: false },
    ],
  });
  assert.deepEqual(findRoute(g, "a", "b").path, ["a", "b"]);
  assert.deepEqual(findRoute(g, "b", "a").path, []);
  assert.deepEqual(findRoute(g, "a", "c").path, []);
  assert.deepEqual(findRoute(g, "a", "a").path, ["a"]);
  assert.throws(() => findRoute(g, "missing", "a"));
});
test("nearest node and distance calculation", () => {
  const n = data.nodes[0];
  assert.equal(nearestNode(graph, n).node.id, n.id);
  assert.equal(haversine(n, n), 0);
  assert.ok(Math.abs(haversine(n, data.nodes[1]) - 11.1195) < 0.01);
});
test("temporary closures choose an alternative without changing source edges", () => {
  assert.equal(findRoute(graph, "a", "c").totalDistance, 24);
  const closed = prepareGraph(data, new Set(["ab"]));
  const result = findRoute(closed, "a", "c");
  assert.deepEqual(result.path, ["a", "d", "c"]);
  assert.equal(result.totalDistance, 30);
  assert.equal(
    result.totalDistance,
    findRoute(closed, "a", "c", "dijkstra").totalDistance,
  );
  assert.equal(data.edges[0].walkable, true);
  assert.deepEqual(
    findRoute(prepareGraph(data, new Set(["ab", "ad"])), "a", "c").path,
    [],
  );
});
test("simulation captures stable frontier snapshots and no route", () => {
  const r = findRoute(graph, "a", "c", "astar", { captureSteps: true });
  assert.equal(r.steps.length, r.trace.length);
  assert.deepEqual(r.steps.at(-1).path, r.path);
  assert.equal(r.steps.at(-1).finished, true);
  for (const frame of r.steps) {
    assert.ok(Math.abs(frame.f - frame.g - frame.h) < 1e-7);
    assert.ok(frame.closed.includes(frame.nodeId));
    assert.ok(!frame.open.some((n) => n.nodeId === frame.nodeId));
    assert.equal(frame.path[0], "a");
    assert.equal(frame.path.at(-1), frame.nodeId);
  }
  assert.equal(r.steps[0].closed.length, 1);
  assert.notEqual(r.steps[0].open, r.steps[1].open);
  const missing = findRoute(
    prepareGraph(data, new Set(["ab", "ad"])),
    "a",
    "c",
    "astar",
    { captureSteps: true },
  );
  assert.equal(missing.steps.at(-1).noRoute, true);
});
