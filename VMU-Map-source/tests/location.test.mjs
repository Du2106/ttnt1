import test from "node:test";
import assert from "node:assert/strict";
import {
  createPositionFilter,
  watchDevicePosition,
  pointInPolygon,
  placeAt,
  locationErrorMessage,
  WATCH_OPTIONS,
} from "../public/js/location.js";

const base = { lat: 20.836, lng: 106.694 };
const fix = (dLat, accuracy, time) => ({ lat: base.lat + dLat, lng: base.lng, accuracy, time });
const metersLat = (m) => m / 111195;

test("watches with high accuracy and no cached positions", async () => {
  assert.equal(WATCH_OPTIONS.enableHighAccuracy, true);
  assert.equal(WATCH_OPTIONS.maximumAge, 0);
  const updates = [];
  let cleared = null;
  const geo = {
    watchPosition(success, error, options) {
      assert.deepEqual(options, WATCH_OPTIONS);
      success({ coords: { latitude: base.lat, longitude: base.lng, accuracy: 12 }, timestamp: 1000 });
      return 7;
    },
    clearWatch(id) {
      cleared = id;
    },
  };
  const stop = watchDevicePosition({ geolocation: geo, onUpdate: (u) => updates.push(u), onError: assert.fail });
  assert.equal(updates.length, 1);
  assert.equal(updates[0].accuracy, 12);
  stop();
  assert.equal(cleared, 7);
});

test("reports insecure context and missing geolocation without calling a provider", () => {
  const codes = [];
  let calls = 0;
  const geo = { watchPosition: () => calls++ };
  watchDevicePosition({ geolocation: geo, secureContext: false, onUpdate: assert.fail, onError: (e) => codes.push(e.code) });
  watchDevicePosition({ onUpdate: assert.fail, onError: (e) => codes.push(e.code) });
  assert.deepEqual(codes, [4, 5]);
  assert.equal(calls, 0);
});

test("filter favours precise fixes over coarse Wi-Fi fixes", () => {
  const filter = createPositionFilter();
  const first = filter.update(fix(0, 80, 0));
  assert.equal(first.accuracy, 80);
  const precise = filter.update(fix(metersLat(40), 8, 2000));
  const moved = (precise.lat - base.lat) / metersLat(40);
  assert.ok(moved > 0.95, "estimate should move almost fully to the precise fix");
  assert.ok(precise.accuracy < 9);
});

test("filter ignores a single coarse or impossible jump but follows a real move", () => {
  const filter = createPositionFilter();
  filter.update(fix(0, 5, 0));
  assert.equal(filter.update(fix(metersLat(5), 120, 1000)), null, "coarse fix ignored");
  assert.equal(filter.update(fix(metersLat(300), 5, 2000)), null, "300 m in 1 s ignored");
  assert.equal(filter.update(fix(metersLat(300), 5, 3000)), null);
  const reset = filter.update(fix(metersLat(300), 5, 4000));
  assert.ok(reset, "third consistent fix restarts the estimate");
  assert.ok(Math.abs(reset.lat - (base.lat + metersLat(300))) < 1e-9);
});

test("filter rejects invalid readings", () => {
  const filter = createPositionFilter();
  assert.equal(filter.update({ lat: NaN, lng: 0, accuracy: 5, time: 0 }), null);
  assert.equal(filter.update({ lat: 0, lng: 0, accuracy: -1, time: 0 }), null);
});

test("detects points inside building polygons, including holes and multipolygons", () => {
  const square = [[0, 0], [0, 1], [1, 1], [1, 0]];
  const hole = [[0.4, 0.4], [0.4, 0.6], [0.6, 0.6], [0.6, 0.4]];
  assert.equal(pointInPolygon({ lat: 0.2, lng: 0.2 }, square), true);
  assert.equal(pointInPolygon({ lat: 1.5, lng: 0.2 }, square), false);
  assert.equal(pointInPolygon({ lat: 0.5, lng: 0.5 }, [square, hole]), false);
  const far = [[5, 5], [5, 6], [6, 6], [6, 5]];
  assert.equal(pointInPolygon({ lat: 5.5, lng: 5.5 }, [[square], [far]]), true);
  const data = {
    features: [{ id: "lake", points: far }, { id: "A4", points: square }],
    places: [{ id: "A4", name: "A4", nodeId: "entrance-A4" }],
  };
  assert.equal(placeAt(data, { lat: 0.2, lng: 0.2 }).id, "A4");
  assert.equal(placeAt(data, { lat: 5.5, lng: 5.5 }), null, "feature without a place is ignored");
});

test("explains location errors", () => {
  assert.match(locationErrorMessage({ code: 1 }), /bị từ chối/);
  assert.match(locationErrorMessage({ code: 3 }), /Hết thời gian/);
  assert.match(locationErrorMessage({ code: 2 }), /không cung cấp/);
});
