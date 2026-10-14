import test from "node:test";
import assert from "node:assert/strict";
import { data } from "./fixture.mjs";
import { findRoute, prepareGraph } from "../public/js/routing.js";
import { explainFrame, explainBfsRoute } from "../public/js/route-explanation.js";

test("BFS minimizes hops rather than meters and preserves weighted distance", () => {
  const graph = prepareGraph({ ...data, edges: [...data.edges, { ...data.edges[0], id: "ac", from: "a", to: "c", distance: 80 }] });
  const bfs = findRoute(graph, "a", "c", "bfs", { captureSteps: true });
  const astar = findRoute(graph, "a", "c");
  assert.deepEqual(bfs.path, ["a", "c"]);
  assert.equal(bfs.totalDistance, 80);
  assert.equal(astar.totalDistance, 24);
  assert.equal(bfs.steps.at(-1).depth, 1);
  assert.ok(explainBfsRoute(bfs, astar).some((s) => s.includes("không sử dụng g, h, f")));
  assert.ok(explainBfsRoute(bfs, astar).some((s) => s.includes("56,0")));
});

test("BFS follows FIFO by layers and discovers every node only once", () => {
  const graph = prepareGraph(data);
  const result = findRoute(graph, "a", "c", "bfs", { captureSteps: true });
  const seen = new Set(["a"]);
  let lastDepth = 0;
  for (const frame of result.steps) {
    assert.equal(frame.candidates[0].nodeId, frame.nodeId);
    assert.ok(frame.depth >= lastDepth);
    lastDepth = frame.depth;
    assert.equal(frame.path.length - 1, frame.depth);
    assert.ok(!("f" in frame));
    assert.match(explainFrame(frame), /FIFO/);
    for (const item of frame.relaxations) {
      assert.ok(!seen.has(item.nodeId));
      seen.add(item.nodeId);
    }
  }
  assert.equal(new Set(result.trace.map((t) => t.nodeId)).size, result.trace.length);
  assert.equal(result.edges.reduce((s, e) => s + e.distance, 0), result.totalDistance);
  assert.deepEqual(result.steps.at(-1).path, result.path);
});

test("BFS respects closures and one-way edges, same start and unreachable goals", () => {
  const graph = prepareGraph(data, new Set(["ab"]));
  assert.deepEqual(findRoute(graph, "a", "c", "bfs").path, ["a", "d", "c"]);
  const oneWay = prepareGraph({ ...data, edges: [{ ...data.edges[0], bidirectional: false }] });
  assert.deepEqual(findRoute(oneWay, "a", "b", "bfs").path, ["a", "b"]);
  const missing = findRoute(oneWay, "b", "a", "bfs", { captureSteps: true });
  assert.deepEqual(missing.path, []);
  assert.ok(missing.steps.at(-1).noRoute);
  assert.match(explainFrame(missing.steps.at(-1)), /không có tuyến/);
  const same = findRoute(oneWay, "a", "a", "bfs", { captureSteps: true });
  assert.equal(same.totalDistance, 0);
  assert.equal(same.steps[0].depth, 0);
  assert.ok(same.steps[0].finished);
  assert.throws(() => findRoute(graph, "missing", "a", "bfs"));
});

test("BFS hop count matches exhaustive simple-path enumeration for every pair", () => {
  const graph = prepareGraph(data);
  function minimum(id, goal, visited = new Set()) {
    if (id === goal) return 0;
    const nextVisited = new Set(visited).add(id);
    return Math.min(Infinity, ...graph.adj.get(id).filter((e) => !nextVisited.has(e.to)).map((e) => 1 + minimum(e.to, goal, nextVisited)));
  }
  for (const a of data.nodes) for (const b of data.nodes) {
    assert.equal(findRoute(graph, a.id, b.id, "bfs").edges.length, minimum(a.id, b.id));
  }
});
