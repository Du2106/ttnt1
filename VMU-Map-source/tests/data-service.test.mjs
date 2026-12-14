import test from "node:test";
import assert from "node:assert/strict";
import { data } from "./fixture.mjs";
import { createDataService, validateDataset } from "../public/js/data-service.js";
const config = {
  supabaseUrl: "https://test-project.supabase.co",
  supabaseKey: "sb_publishable_test",
};
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test("live sync checks only the revision until the shared map changes", async () => {
  const calls = [];
  const service = await createDataService({ config, fetcher: async (url, options) => {
    calls.push(url);
    assert.equal(options.cache, "no-store");
    return response(url.includes("select=updated_at") ? [{ updated_at: "two" }] : [{ data, updated_at: "two" }]);
  } });
  assert.equal(await service.loadIfChanged("two"), null);
  assert.equal(calls.length, 1);
  assert.equal((await service.loadIfChanged("one")).revision, "two");
  assert.equal(calls.length, 3);
});
test("rejects malformed dataset and secret credentials before requesting the service", async () => {
  assert.throws(() =>
    validateDataset({
      ...data,
      places: [{ ...data.places[0], nodeId: "missing" }],
    }),
  );
  assert.throws(() =>
    validateDataset({ ...data, nodes: [...data.nodes, data.nodes[0]] }),
  );
  await assert.rejects(
    createDataService({
      config: { ...config, supabaseKey: "sb_secret_no" },
      fetcher: () => {
        throw Error("unexpected");
      },
    }),
  );
});
test("public dataset load uses only publishable key and reads shared revision", async () => {
  const calls = [];
  const service = await createDataService({
    config,
    fetcher: async (url, options) => {
      calls.push([url, options]);
      return response([{ data, updated_at: "2026-10-05T00:00:00Z" }]);
    },
  });
  const loaded = await service.load();
  assert.equal(loaded.remote, true);
  assert.equal(loaded.revision, "2026-10-05T00:00:00Z");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].headers.apikey, config.supabaseKey);
  assert.equal(calls[0][1].headers.Authorization, undefined);
});
test("login rejects authenticated users without admin membership and revokes their session", async () => {
  const calls = [];
  const service = await createDataService({
    config,
    fetcher: async (url) => {
      calls.push(url);
      return response(
        url.includes("/token")
          ? { access_token: "user-token", user: { id: "user-id" } }
          : url.includes("admin_users")
            ? []
            : null,
      );
    },
  });
  await assert.rejects(
    service.login("user@example.test", "password"),
    /quyền quản trị/,
  );
  assert.ok(calls.at(-1).endsWith("/auth/v1/logout"));
});
test("save carries authenticated token and detects concurrent updates without overwriting", async () => {
  let options, path;
  const service = await createDataService({
    config,
    fetcher: async (url, o) => {
      path = url;
      options = o;
      return response([]);
    },
  });
  await assert.rejects(
    service.save(data, "2026-10-05T00:00:00Z", "admin-token"),
    /người khác/,
  );
  assert.equal(options.headers.Authorization, "Bearer admin-token");
  assert.equal(options.method, "PATCH");
  assert.ok(path.includes("updated_at=eq."));
  assert.deepEqual(JSON.parse(options.body), { data });
});
test("unconfigured service refuses reads and writes without loading local files", async () => {
  const service = await createDataService({
    config: {},
    fetcher: async () => {
      throw Error("unexpected request");
    },
  });
  await assert.rejects(service.load(), /Chưa cấu hình/);
  await assert.rejects(service.save(data, null, "token"), /Chưa cấu hình/);
});
test("empty Supabase allows the administrator to import the first dataset", async () => {
  let options;
  const service = await createDataService({
    config,
    fetcher: async (url, o) => {
      options = o;
      return response(o.method === "POST" ? [{ updated_at: "first" }] : []);
    },
  });
  assert.deepEqual(await service.load(), {
    data: null,
    revision: null,
    remote: true,
  });
  assert.equal(await service.save(data, null, "admin-token"), "first");
  assert.equal(options.method, "POST");
  assert.deepEqual(JSON.parse(options.body), { id: "campus", data });
});

test("validates optional place details and notices", async () => {
  const { validateDataset } = await import("../public/js/data-service.js");
  const { data } = await import("./fixture.mjs");
  const withDetails = (place, extra = {}) => ({
    ...structuredClone(data),
    ...extra,
    places: data.places.map((p, i) => (i === 0 ? { ...p, ...place } : p)),
  });
  validateDataset(withDetails({ description: "Khoa CNTT", floors: 5, hours: "7:00–21:00", photo: "https://example.com/a.jpg" }, { notices: ["Đường sau A4 đang sửa"] }));
  assert.throws(() => validateDataset(withDetails({ photo: "javascript:alert(1)" })), /https/);
  assert.throws(() => validateDataset(withDetails({ floors: 2.5 })));
  assert.throws(() => validateDataset(withDetails({}, { notices: [""] })), /Thông báo/);
});
