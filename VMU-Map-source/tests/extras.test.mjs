import test from "node:test";
import assert from "node:assert/strict";
import {
  parseRoomQuery,
  findBuildingByCode,
  readRouteParams,
  shareUrl,
  createIdList,
  progressOnRoute,
  visibleLabels,
  safeImageUrl,
} from "../public/js/extras.js";

test("parses room queries in common formats", () => {
  for (const q of ["A4-301", "a4 301", "A4.301", "a4301", "A4 - P301", "phòng 301 A4", "P.301 tòa A4"])
    assert.deepEqual(parseRoomQuery(q), { building: "a4", floor: 3, room: "301" }, q);
  assert.equal(parseRoomQuery("thư viện"), null);
  assert.equal(parseRoomQuery("A4"), null);
});

test("finds a building by code without matching longer codes", () => {
  const places = [
    { id: "1", name: "A41" },
    { id: "2", name: "A4 — Công nghệ thông tin" },
    { id: "3", name: "Thư viện", mapLabel: "C1" },
  ];
  assert.equal(findBuildingByCode(places, "a4").id, "2");
  assert.equal(findBuildingByCode(places, "C1").id, "3");
  assert.equal(findBuildingByCode(places, "b9"), null);
});

test("builds and reads share links", () => {
  const link = shareUrl("https://ttnt1.vercel.app/?x=1#y", { to: "way/12" });
  assert.equal(link, "https://ttnt1.vercel.app/?to=way%2F12");
  assert.deepEqual(readRouteParams(new URL(link).search), { from: null, to: "way/12" });
  assert.deepEqual(readRouteParams("?from=" + "x".repeat(300)), { from: null, to: null });
});

test("keeps recent and favourite lists in storage", () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  const recent = createIdList(storage, "r", 3);
  for (const id of ["a", "b", "c", "a", "d"]) recent.push(id);
  assert.deepEqual(recent.get(), ["d", "a", "c"]);
  const fav = createIdList(storage, "f");
  fav.toggle("x");
  assert.equal(fav.has("x"), true);
  fav.toggle("x");
  assert.equal(fav.has("x"), false);
  map.set("bad", "{");
  assert.deepEqual(createIdList(storage, "bad").get(), []);
  assert.deepEqual(createIdList(null, "none").get(), []);
});

test("measures progress along a route", () => {
  const line = [[0, 0], [0, 0.001], [0.001, 0.001]]; // ~111 m east, then ~111 m north
  const start = progressOnRoute({ lat: 0, lng: 0 }, line);
  assert.ok(Math.abs(start.total - 221) < 2);
  assert.ok(Math.abs(start.remaining - start.total) < 1);
  const middle = progressOnRoute({ lat: 0.0001, lng: 0.0005 }, line);
  assert.ok(Math.abs(middle.offRoute - 11) < 1);
  assert.ok(Math.abs(middle.remaining - 166) < 2);
  assert.equal(middle.index, 0);
  assert.ok(progressOnRoute({ lat: 0.001, lng: 0.001 }, line).remaining < 0.5);
});

test("hides overlapping labels, keeping priority labels", () => {
  const rect = (id, left, top, priority = 0) => ({ id, left, top, right: left + 40, bottom: top + 16, priority });
  const visible = visibleLabels([rect("a", 0, 0), rect("b", 30, 5), rect("c", 100, 0), rect("d", 10, 2, 1)]);
  assert.deepEqual([...visible].sort(), ["c", "d"]);
});

test("accepts only https image links", () => {
  assert.equal(safeImageUrl("https://example.com/a.jpg"), "https://example.com/a.jpg");
  assert.equal(safeImageUrl("javascript:alert(1)"), null);
  assert.equal(safeImageUrl("http://example.com/a.jpg"), null);
  assert.equal(safeImageUrl(undefined), null);
});
