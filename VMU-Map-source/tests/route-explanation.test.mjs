import test from "node:test";
import assert from "node:assert/strict";
import { data } from "./fixture.mjs";
import { prepareGraph, findRoute, haversine } from "../public/js/routing.js";
import { explainFrame, explainRoute } from "../public/js/route-explanation.js";

test("each chosen node has minimal f in the queue before relaxation", () => {
  const graph = prepareGraph(data);
  const result = findRoute(graph, "a", "c", "astar", { captureSteps: true });
  for (const frame of result.steps) {
    assert.equal(frame.candidates[0].nodeId, frame.nodeId);
    assert.ok(frame.candidates.every((item) => item.f >= frame.f - 1e-9));
    for (const item of frame.candidates) assert.ok(Math.abs(item.f - item.g - item.h) < 1e-9);
    for (const item of frame.relaxations) assert.ok(item.previousG === null || item.g < item.previousG);
    assert.match(explainFrame(frame), /nhỏ nhất/);
  }
  assert.equal(result.steps.at(-1).h, 0);
  const reason = explainRoute(result, findRoute(graph, "a", "c", "dijkstra"));
  assert.ok(reason.some((line) => line.includes("Kết quả khớp")));
  assert.ok(reason.some((line) => line.includes("chưa cộng đoạn tiếp cận")));
});

test("heuristic remains a lower bound when edge rounding is within tolerance", () => {
  const edge = { ...data.edges[0], distance: haversine(data.nodes[0], data.nodes[1]) - 0.005 };
  const graph = prepareGraph({ ...data, edges: [edge] });
  const result = findRoute(graph, "a", "b", "astar", { captureSteps: true });
  assert.ok(graph.heuristicScale < 1);
  assert.ok(result.steps[0].h <= result.totalDistance + 1e-9);
  assert.equal(result.totalDistance, findRoute(graph, "a", "b", "dijkstra").totalDistance);
});

test("explanation does not claim an unreachable or mismatched result is shortest", () => {
  const result = findRoute(prepareGraph(data), "a", "c");
  assert.ok(explainRoute(result, { ...result, totalDistance: 99 }).some((line) => line.includes("chưa khớp")));
  assert.match(explainRoute({ path: [] }, { path: [] })[0], /Không có tuyến/);
  const missing = findRoute(prepareGraph(data, new Set(["ab", "ad"])), "a", "c", "astar", { captureSteps: true });
  assert.match(explainFrame(missing.steps.at(-1)), /không có đường nối/);
});
