// Tiện ích thuần (không phụ thuộc DOM/Leaflet) cho tìm phòng, chia sẻ,
// lưu gần đây/yêu thích, chỉ đường trực tiếp và chống chồng nhãn.

export const normalizeText = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();

// "A4-301", "a4 301", "A4.301", "phòng 301 A4" → { building: "a4", floor: 3, room: "301" }
export function parseRoomQuery(query) {
  const q = normalizeText(query).replace(/\s+/g, " ");
  let m = q.match(/^([a-z]{1,2}\d{1,2})\s*[-._ ]?\s*(?:phong|p\.?)?\s*(\d)(\d{2})$/);
  if (m) return { building: m[1], floor: Number(m[2]), room: m[2] + m[3] };
  m = q.match(/^(?:phong|p\.?)\s*(\d)(\d{2})\s*[-._ ]?\s*(?:toa|nha)?\s*([a-z]{1,2}\d{1,2})$/);
  if (m) return { building: m[3], floor: Number(m[1]), room: m[1] + m[2] };
  return null;
}

// Tòa có tên hoặc nhãn bắt đầu bằng mã (A4 khớp "A4 — Công nghệ thông tin", không khớp "A41").
export function findBuildingByCode(places, code) {
  const c = normalizeText(code);
  const re = new RegExp("^" + c + "(?![a-z0-9])");
  return places.find((p) => re.test(normalizeText(p.mapLabel || "")) || re.test(normalizeText(p.name))) || null;
}

export function readRouteParams(search) {
  const params = new URLSearchParams(search);
  const clean = (v) => (v && v.length <= 250 ? v : null);
  return { from: clean(params.get("from")), to: clean(params.get("to")) };
}

export function shareUrl(base, { from, to } = {}) {
  const url = new URL(base);
  url.search = "";
  url.hash = "";
  if (from) url.searchParams.set("from", from);
  if (to) url.searchParams.set("to", to);
  return url.toString();
}

export function createIdList(storage, key, limit = 50) {
  const read = () => {
    try {
      const value = JSON.parse(storage?.getItem(key) ?? "[]");
      return Array.isArray(value) ? value.filter((v) => typeof v === "string").slice(0, limit) : [];
    } catch {
      return [];
    }
  };
  const write = (ids) => {
    try {
      storage?.setItem(key, JSON.stringify(ids.slice(0, limit)));
    } catch {
      // bộ nhớ đầy hoặc bị chặn: bỏ qua
    }
    return ids.slice(0, limit);
  };
  return {
    get: read,
    has: (id) => read().includes(id),
    push: (id) => write([id, ...read().filter((v) => v !== id)]),
    toggle(id) {
      const ids = read();
      return write(ids.includes(id) ? ids.filter((v) => v !== id) : [id, ...ids]);
    },
  };
}

// Chiếu điểm lên tuyến (mảng [lat,lng]); trả khoảng cách lệch, quãng còn lại và chỉ số đoạn.
export function progressOnRoute(point, line) {
  if (!line?.length) return null;
  const lat0 = (point.lat * Math.PI) / 180;
  const kx = 111320 * Math.cos(lat0),
    ky = 110540;
  const xy = ([lat, lng]) => [(lng - point.lng) * kx, (lat - point.lat) * ky];
  const pts = line.map(xy);
  const lengths = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    lengths.push(d);
    total += d;
  }
  if (pts.length === 1) return { offRoute: Math.hypot(...pts[0]), remaining: 0, index: 0, total: 0 };
  let best = { offRoute: Infinity, along: 0, index: 0 },
    walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1],
      [bx, by] = pts[i];
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len2)) : 0;
    const d = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (d < best.offRoute) best = { offRoute: d, along: walked + t * lengths[i - 1], index: i - 1 };
    walked += lengths[i - 1];
  }
  return { offRoute: best.offRoute, remaining: Math.max(0, total - best.along), index: best.index, total };
}

// Chọn nhãn được hiển thị: nhãn ưu tiên trước, bỏ nhãn chồng lên nhãn đã giữ.
export function visibleLabels(rects, gap = 2) {
  const kept = [];
  const visible = new Set();
  for (const r of [...rects].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))) {
    const overlaps = kept.some(
      (k) => r.left < k.right + gap && r.right + gap > k.left && r.top < k.bottom + gap && r.bottom + gap > k.top,
    );
    if (!overlaps) {
      kept.push(r);
      visible.add(r.id);
    }
  }
  return visible;
}

export function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
