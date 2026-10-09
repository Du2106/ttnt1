import test from "node:test";
import assert from "node:assert/strict";
import { bearing, turnType, buildDirections } from "../public/js/directions.js";

test("bearings and turns handle north wraparound", () => {
  assert.equal(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 90);
  assert.equal(turnType(350, 10), "straight");
  assert.equal(turnType(0, 90), "right");
  assert.equal(turnType(90, 0), "left");
  assert.equal(turnType(0, 180), "uturn");
});

test("directions follow path orientation rather than bidirectional edge storage", () => {
  const graph = {
    nodes: new Map([
      ["a", { lat: 0, lng: 0 }],
      ["b", { lat: 0, lng: 1 }],
      ["c", { lat: 1, lng: 1 }],
    ]),
  };
  const edges = [
    { from: "a", to: "b", name: "Đường A", distance: 10 },
    { from: "b", to: "c", name: "Đường A", distance: 20 },
  ];
  const forward = buildDirections(graph, { path: ["a", "b", "c"], edges });
  const reverse = buildDirections(graph, {
    path: ["c", "b", "a"],
    edges: [...edges].reverse(),
  });
  assert.equal(forward[1].turn, "left");
  assert.equal(reverse[1].turn, "right");
  assert.equal(
    reverse.reduce((sum, step) => sum + step.distance, 0),
    30,
  );
  assert.deepEqual(reverse.at(-1).points, [[0, 0]]);
});

test("merge straight legs, preserve distance, and handle same-node or missing routes", () => {
  const graph = {
    nodes: new Map([
      ["a", { lat: 0, lng: 0 }],
      ["b", { lat: 0, lng: 1 }],
      ["c", { lat: 0, lng: 2 }],
    ]),
  };
  const steps = buildDirections(graph, {
    path: ["a", "b", "c"],
    edges: [
      { name: "Đường A", distance: 10 },
      { name: "Đường A", distance: 20 },
    ],
  });
  assert.equal(steps.length, 2);
  assert.equal(steps[0].distance, 30);
  assert.equal(steps[0].points.length, 3);
  assert.deepEqual(buildDirections(graph, { path: [], edges: [] }), []);
  assert.equal(
    buildDirections(graph, { path: ["a"], edges: [] })[0].turn,
    "arrival",
  );
});
