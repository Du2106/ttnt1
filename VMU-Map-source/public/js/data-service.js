import { prepareGraph } from "./routing.js";

export function validateDataset(data) {
  if (!data?.places?.length || !data?.nodes?.length)
    throw Error("Dữ liệu cần ít nhất một địa điểm và một nút đường.");
  if (
    !data ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges) ||
    !Array.isArray(data.places) ||
    !Array.isArray(data.features) ||
    !Array.isArray(data.roads) ||
    !Array.isArray(data.boundary)
  )
    throw Error("Tệp không đúng cấu trúc dữ liệu khuôn viên.");
  if (
    JSON.stringify(data).length > 5000000 ||
    data.nodes.length > 20000 ||
    data.edges.length > 50000 ||
    data.places.length > 1000
  )
    throw Error("Dữ liệu vượt giới hạn cho phép.");
  const validPoint = (p) =>
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180;
  const text = (s) => typeof s === "string" && s.length > 0 && s.length <= 250;
  for (const node of data.nodes)
    if (!text(node.id) || !validPoint(node))
      throw Error("Nút đường không hợp lệ.");
  if (new Set(data.nodes.map((n) => n.id)).size !== data.nodes.length)
    throw Error("ID nút đường bị trùng.");
  const graph = prepareGraph(data);
  for (const edge of data.edges)
    if (
      !text(edge.id) ||
      !text(edge.name) ||
      typeof edge.walkable !== "boolean" ||
      typeof edge.bidirectional !== "boolean"
    )
      throw Error("Thông tin đoạn đường không hợp lệ.");
  if (new Set(data.edges.map((e) => e.id)).size !== data.edges.length)
    throw Error("ID đoạn đường bị trùng.");
  for (const place of data.places)
    if (
      !text(place.id) ||
      !text(place.name) ||
      !text(place.category) ||
      !validPoint(place) ||
      (place.entrance != null && !validPoint(place.entrance)) ||
      !graph.nodes.has(place.nodeId) ||
      !Number.isFinite(place.accessDistance) ||
      place.accessDistance < 0
    )
      throw Error("Địa điểm không hợp lệ hoặc thiếu nút đường.");
  const optionalText = (value, max) =>
    value === undefined || (typeof value === "string" && value.length <= max);
  for (const place of data.places)
    if (
      !optionalText(place.description, 600) ||
      !optionalText(place.hours, 80) ||
      !(place.photo === undefined || (typeof place.photo === "string" && /^https:\/\//.test(place.photo) && place.photo.length <= 500)) ||
      !(place.floors === undefined || (Number.isInteger(place.floors) && place.floors >= 0 && place.floors <= 60))
    )
      throw Error("Thông tin mô tả địa điểm không hợp lệ (ảnh phải là đường dẫn https).");
  if (
    data.notices !== undefined &&
    (!Array.isArray(data.notices) || data.notices.length > 5 || !data.notices.every((n) => typeof n === "string" && n.length > 0 && n.length <= 300))
  )
    throw Error("Thông báo không hợp lệ.");
  if (new Set(data.places.map((p) => p.id)).size !== data.places.length)
    throw Error("ID địa điểm bị trùng.");
  const points = (value) =>
    Array.isArray(value) &&
    value.length > 0 &&
    (typeof value[0] === "number"
      ? value.length === 2 && validPoint({ lat: value[0], lng: value[1] })
      : value.every(points));
  if (
    !points(data.boundary) ||
    data.features.some((f) => !points(f.points)) ||
    data.roads.some((r) => !points(r.points))
  )
    throw Error("Hình học bản đồ không hợp lệ.");
  return data;
}

export async function createDataService({ fetcher = fetch, config } = {}) {
  config ??= globalThis.mapConfig ?? await (await fetcher("config.json")).json();
  const url = config.supabaseUrl?.replace(/\/$/, "") || "";
  const key = config.supabaseKey || "";
  const configured = Boolean(url && key);
  if (
    configured &&
    (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ||
      !key.startsWith("sb_publishable_"))
  )
    throw Error("Cấu hình Supabase không hợp lệ. Chỉ sử dụng publishable key.");
  async function request(
    path,
    { token, method = "GET", body, headers = {} } = {},
  ) {
    if (!configured) throw Error("Chưa cấu hình Supabase.");
    let initial;
    if (config === globalThis.mapConfig && path === "/rest/v1/map_settings?id=eq.campus&select=data,updated_at") {
      initial = globalThis.initialCampus;
      delete globalThis.initialCampus;
    }
    const response = (initial && await initial) ?? await fetcher(url + path, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        apikey: key,
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      if (response.status === 401)
        throw Error("Thông tin đăng nhập không đúng hoặc phiên đã hết hạn.");
      if (response.status === 403)
        throw Error("Tài khoản không có quyền quản trị.");
      throw Error(
        "Không thực hiện được yêu cầu tới máy chủ (" +
          response.status +
          "). Kiểm tra cấu hình và quyền dữ liệu.",
      );
    }
    return response.status === 204 ? null : response.json();
  }
  return {
    configured,
    connection: { url, key },
    async loadIfChanged(revision) {
      const rows = await request("/rest/v1/map_settings?id=eq.campus&select=updated_at");
      const next = rows[0]?.updated_at ?? null;
      if (next === revision) return null;
      return this.load();
    },
    async load() {
      const rows = await request(
        "/rest/v1/map_settings?id=eq.campus&select=data,updated_at",
      );
      return rows.length
        ? {
            data: validateDataset(rows[0].data),
            revision: rows[0].updated_at,
            remote: true,
          }
        : { data: null, revision: null, remote: true };
    },
    async login(email, password) {
      const session = await request("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email, password },
      });
      const admins = await request(
        "/rest/v1/admin_users?user_id=eq." +
          encodeURIComponent(session.user.id) +
          "&select=user_id",
        { token: session.access_token },
      );
      if (!admins.length) {
        await request("/auth/v1/logout", {
          method: "POST",
          token: session.access_token,
        });
        throw Error("Tài khoản không có quyền quản trị.");
      }
      return session;
    },
    logout: (token) => request("/auth/v1/logout", { method: "POST", token }),
    async save(data, revision, token) {
      validateDataset(data);
      const rows = await request(
        "/rest/v1/map_settings?id=eq.campus" +
          (revision ? "&updated_at=eq." + encodeURIComponent(revision) : ""),
        {
          method: revision ? "PATCH" : "POST",
          token,
          headers: { Prefer: "return=representation" },
          body: revision ? { data } : { id: "campus", data },
        },
      );
      if (!rows?.length)
        throw Error(
          "Dữ liệu đã được người khác cập nhật. Tải lại trước khi lưu.",
        );
      return rows[0].updated_at;
    },
  };
}
