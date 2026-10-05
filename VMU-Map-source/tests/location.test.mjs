import test from "node:test";
import assert from "node:assert/strict";
import { getDevicePosition, locationErrorMessage } from "../public/js/location.js";
const position = (accuracy) => ({
  coords: { latitude: 20.836, longitude: 106.694, accuracy },
});
function provider(responses) {
  const calls = [];
  return {
    calls,
    getCurrentPosition(success, error, options) {
      calls.push(options);
      const next = responses.shift();
      if (next.coords) success(next);
      else error(next);
    },
  };
}
test("uses available accurate location without extra requests", async () => {
  const geo = provider([position(25)]);
  const result = await getDevicePosition({ geolocation: geo });
  assert.equal(result.coords.accuracy, 25);
  assert.equal(geo.calls.length, 1);
  assert.equal(geo.calls[0].enableHighAccuracy, false);
  assert.equal(geo.calls[0].maximumAge, 0);
});
test("retries unavailable and timed out location with higher accuracy", async () => {
  for (const code of [2, 3]) {
    const geo = provider([{ code }, position(20)]);
    let retries = 0;
    const result = await getDevicePosition({
      geolocation: geo,
      onRetry: () => retries++,
    });
    assert.equal(result.coords.accuracy, 20);
    assert.equal(geo.calls.length, 2);
    assert.equal(geo.calls[1].enableHighAccuracy, true);
    assert.equal(retries, 1);
  }
});
test("does not retry denied permission or return a fix after revocation", async () => {
  const geo = provider([{ code: 1 }]);
  await assert.rejects(
    getDevicePosition({ geolocation: geo }),
    (e) => e.code === 1,
  );
  assert.equal(geo.calls.length, 1);
  await assert.rejects(
    getDevicePosition({ geolocation: provider([position(500), { code: 1 }]) }),
    (e) => e.code === 1,
  );
});
test("keeps approximate result when precision improvement is unavailable", async () => {
  const geo = provider([position(500), { code: 3 }]);
  const result = await getDevicePosition({ geolocation: geo });
  assert.equal(result.coords.accuracy, 500);
  assert.equal(geo.calls.length, 2);
});
test("reports final errors and does not call a provider in insecure contexts", async () => {
  const geo = provider([{ code: 2 }, { code: 3 }]);
  await assert.rejects(
    getDevicePosition({ geolocation: geo }),
    (e) => e.code === 3,
  );
  assert.match(locationErrorMessage({ code: 3 }), /Hết thời gian/);
  assert.match(locationErrorMessage({ code: 2 }), /không cung cấp/);
  const secureGeo = provider([position(20)]);
  await assert.rejects(
    getDevicePosition({ geolocation: secureGeo, secureContext: false }),
    (e) => e.code === 4,
  );
  assert.equal(secureGeo.calls.length, 0);
  await assert.rejects(getDevicePosition({}), (e) => e.code === 5);
});
