import { prepareGraph, findRoute, nearestNode } from "./routing.js";
import { withEntrances } from "./entrances.js";
import { watchDevicePosition, placeAt, locationErrorMessage } from "./location.js";
import { createPlayback } from "./simulation.js";
import { createDataService, validateDataset } from "./data-service.js";
import { buildDirections, directionLabels, bearing } from "./directions.js";
import { explainFrame, explainRoute, explainBfsRoute } from "./route-explanation.js";
import { createLiveSync, subscribeToCampus } from "./live-sync.js";
import { createProgressAnimation } from "./motion.js";
import { haversine } from "./routing.js";
import {
  parseRoomQuery,
  findBuildingByCode,
  readRouteParams,
  shareUrl,
  createIdList,
  progressOnRoute,
  visibleLabels,
  safeImageUrl,
} from "./extras.js";
const $ = (id) => document.getElementById(id);
const tooltipText = (text) => {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
};
const status = (text, error = false) => {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
};
let data,
  graph,
  map,
  routeLayer,
  networkLayer,
  gpsMarker,
  gpsAccuracy,
  stopTracking = null,
  centeredOnGps = false,
  gpsHadFix = false,
  currentResult,
  currentGps = null,
  filter = "all",
  markers = new Map();
let baseGraph,
  routeLine = [],
  stepLayer,
  mapStart = null,
  pickedMarker,
  simulationLayer,
  closureLayer,
  mapMode = "",
  networkVisible = false,
  blockedEdges = new Set();
const buildingLayers = new Map();
const safeStorage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
const recentPlaces = createIdList(safeStorage, "vmu:recent", 8);
const favoritePlaces = createIdList(safeStorage, "vmu:favorites", 50);
let routeParamsApplied = false;
let service, liveSync, lastFrame = null;
const motion = createProgressAnimation();
const simulationNodes = new Map(), simulationEdges = new Map();
let simulationPath, simulationCursor, simulationIndex = -1;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function clearSimulation() {
  motion.stop();
  simulationLayer?.clearLayers();
  simulationNodes.clear();
  simulationEdges.clear();
  simulationPath = simulationCursor = null;
  simulationIndex = -1;
}
function updateCompass(from, to) {
  const heading = from && to && (from.lat !== to.lat || from.lng !== to.lng) ? bearing(from, to) : null;
  $("compass-course").toggleAttribute("hidden", heading === null);
  if (heading !== null) $("compass-course").setAttribute("transform", `rotate(${heading} 36 36)`);
  $("compass-caption").textContent = heading === null ? "Bắc ở trên" : `Đoạn xét ${Math.round(heading)}°`;
  $("compass").setAttribute("aria-label", `La bàn mini Bắc ở trên${heading === null ? "" : `, hướng đoạn đang xét ${Math.round(heading)} độ`}`);
}
let refreshBuildings = () => {};
const fmt = (m) =>
  m >= 1000
    ? (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + " km"
    : Math.round(m) + " m";
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase();
const place = (id) => data.places.find((p) => p.id === id);
const title = (p) =>
  p.name
    .replace("Đại học Hàng hải Việt Nam", "")
    .replace("Đại học Hàng hải", "")
    .trim();
function reset() {
  playback.clear();
  clearSimulation();
  updateCompass();
  lastFrame = null;
  $("astar-map-card").hidden = true;
  map?.invalidateSize({ pan: false });
  if (map && routeLayer && !map.hasLayer(routeLayer)) routeLayer.addTo(map);
  $("simulation").hidden = true;
  routeLayer?.clearLayers();
  stepLayer?.clearLayers();
  routeLine = [];
  currentResult = null;
  $("result").hidden = true;
  $("nav-banner").hidden = true;
  refreshBuildings();
}
function endpoint(which) {
  if (which === "start" && $("start").value === "map") return mapStart;
  if (which === "start" && $("start").value === "gps")
    return {
      name: "Vị trí của tôi",
      nodeId: currentGps.node.id,
      accessDistance: Math.round(currentGps.distance),
      lat: currentGps.point.lat,
      lng: currentGps.point.lng,
    };
  return place($(which).value);
}
function options() {
  for (const id of ["start", "goal"]) {
    const select = $(id);
    select.replaceChildren();
    for (const p of data.places) select.add(new Option(title(p), p.id));
  }
  const first = data.places.find((p) => p.name === "A6") || data.places[0],
    goal =
      data.places.find((p) => p.category === "Thư viện") ||
      data.places[1] ||
      first;
  $("start").value = first.id;
  $("goal").value = goal.id;
}
const FIXED_FILTERS = [
  ["fav", "★ Đã lưu"],
  ["recent", "Gần đây"],
  ["near", "◎ Gần tôi"],
];
function renderFilters() {
  const categories = [...new Set(data.places.map((p) => p.category))];
  const values = new Set(["all", ...categories, ...FIXED_FILTERS.map(([v]) => v)]);
  if (!values.has(filter)) filter = "all";
  $("filters").replaceChildren(
    ...[["all", "Tất cả"], ...categories.map((c) => [c, c]), ...FIXED_FILTERS].map(([value, label]) => {
      const b = document.createElement("button");
      b.dataset.filter = value;
      b.textContent = label;
      b.classList.toggle("active", value === filter);
      return b;
    }),
  );
}
const placeSymbol = (p) =>
  ({ "Thư viện": "▤", "Thể thao": "◉", "Căng tin": "☕", "Ký túc xá": "⌂", "Nhà xe": "P", "Y tế": "✚", "Nhà vệ sinh": "WC", "Cổng": "⛩", "Cảnh quan": "❀" })[p.category] || "▥";
function searchResults() {
  const raw = $("search").value;
  const room = parseRoomQuery(raw);
  const building = room && findBuildingByCode(data.places, room.building);
  if (building) return { room, found: [building] };
  const query = normalize(raw);
  return {
    room: null,
    found: data.places.filter(
      (p) =>
        normalize(p.name).includes(query) ||
        normalize(p.mapLabel || "").includes(query) ||
        normalize(p.description || "").includes(query),
    ),
  };
}
function list() {
  const { room, found: matches } = searchResults();
  let found = matches;
  let distances = null;
  if (filter === "fav") found = found.filter((p) => favoritePlaces.has(p.id));
  else if (filter === "recent") {
    const order = recentPlaces.get();
    found = found.filter((p) => order.includes(p.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  } else if (filter === "near") {
    if (currentGps) {
      distances = new Map(found.map((p) => [p.id, haversine(currentGps.point, p)]));
      found = [...found].sort((a, b) => distances.get(a.id) - distances.get(b.id));
    }
  } else if (filter !== "all") found = found.filter((p) => p.category === filter);
  $("places").replaceChildren();
  $("place-count").textContent = found.length;
  for (const p of found) {
    const row = document.createElement("div");
    row.className = "place-row";
    const button = document.createElement("button");
    button.className = "place";
    const symbol = document.createElement("span");
    symbol.className = "place-symbol";
    symbol.textContent = placeSymbol(p);
    const text = document.createElement("span"),
      name = document.createElement("strong"),
      sub = document.createElement("small");
    name.textContent = title(p);
    sub.textContent = distances
      ? fmt(distances.get(p.id)) + " · " + p.category
      : p.description
        ? p.description.split(/[;\n]/)[0]
        : p.category + (p.annotationSource ? " · ghi chú công năng" : " · dữ liệu OSM");
    text.append(name, sub);
    const chevron = document.createElement("span");
    chevron.className = "chevron";
    chevron.textContent = "›";
    button.append(symbol, text, chevron);
    button.onclick = () => {
      choose(p.id, "goal");
      map.setView([p.lat, p.lng], 18);
      markers.get(p.id)?.openPopup();
    };
    const star = document.createElement("button");
    star.className = "favorite";
    const favorite = favoritePlaces.has(p.id);
    star.textContent = favorite ? "★" : "☆";
    star.setAttribute("aria-pressed", String(favorite));
    star.setAttribute("aria-label", (favorite ? "Bỏ lưu " : "Lưu ") + title(p));
    star.onclick = () => {
      favoritePlaces.toggle(p.id);
      list();
    };
    row.append(button, star);
    $("places").append(row);
  }
  if (!found.length) {
    const e = document.createElement("p");
    e.className = "empty";
    e.textContent =
      filter === "fav"
        ? "Chưa lưu địa điểm nào. Bấm ☆ cạnh một địa điểm để lưu."
        : filter === "recent"
          ? "Chưa có địa điểm tìm gần đây."
          : "Không tìm thấy địa điểm. Thử tên như A6, thư viện hoặc phòng A4-301.";
    $("places").append(e);
  }
  if (filter === "near" && !currentGps)
    status("Bấm “Vị trí của tôi” để sắp xếp địa điểm theo khoảng cách từ bạn.");
  if (room && matches.length)
    status(`Phòng ${room.room} ở tầng ${room.floor} của ${title(matches[0])}. Bấm Tìm đường để đi đến tòa này.`);
  const old = $("goal").value;
  $("goal").replaceChildren();
  for (const p of matches) $("goal").add(new Option(title(p), p.id));
  if ([...$("goal").options].some((o) => o.value === old)) $("goal").value = old;
}
function choose(id, which) {
  setMapMode("");
  if (which === "goal") {
    $("search").value = "";
    list();
  }
  $(which).value = id;
  syncPickedMarker();
  reset();
  status("Đã chọn " + title(place(id)) + ". Bấm Tìm đường để xem tuyến.");
}
function renderRoute({ fit = true, reveal = true } = {}) {
  reset();
  const a = endpoint("start"),
    b = endpoint("goal");
  if (!a || !b) {
    status("Hãy chọn đủ điểm bắt đầu và điểm đến.", true);
    return;
  }
  setMapMode("");
  const algorithm = $("algorithm").value;
  const bfs = algorithm === "bfs";
  const result = findRoute(graph, a.nodeId, b.nodeId, algorithm, {
    captureSteps: true,
  });
  playback.load(result.steps);
  $("simulation").hidden = true;
  $("sim-caption").textContent =
    `Chọn Chạy hoặc Từng bước để xem ${bfs ? "BFS" : "A*"} tìm tuyến.`;
  $("sim-values").textContent =
    bfs ? "BFS duyệt theo số cạnh bằng hàng đợi FIFO; không dùng g, h, f." : "g: chi phí đã đi · h: ước lượng còn lại · f = g + h (mét).";
  $("simulation-title").textContent = "Mô phỏng " + (bfs ? "BFS" : "A*");
  $("show-simulation").textContent = bfs ? "Xem BFS duyệt từng lớp trên bản đồ" : "Xem A* chọn đường và các giá trị g h f";
  $("frontier-title").textContent = bfs ? "Hàng đợi FIFO từ đầu đến cuối" : "Các nút chờ xét theo f";
  $("astar-map-card").setAttribute("aria-label", bfs ? "BFS đang duyệt theo lớp" : "Giá trị A star tại nút đang xét");
  for (const [index, key] of ["g", "h", "f"].entries()) {
    $("metric-" + key).textContent = bfs ? ["Độ sâu", "Hàng đợi", "Khoảng cách"][index] : ["g", "h", "f = g + h"][index];
    $("hint-" + key).textContent = bfs ? ["Số cạnh từ đầu", "Nút đang chờ", "Không dùng ưu tiên"][index] : ["Đã đi từ đầu", "Ước lượng tới đích", "Ưu tiên nhỏ nhất"][index];
  }
  for (const body of ["trace", "sim-frontier"]) {
    const headings = $(body).closest("table").querySelectorAll("th");
    (bfs ? ["Nút", "Số cạnh", "Mét", "FIFO"] : ["Nút", "g", "h", "f"]).forEach((label, index) => { headings[index].textContent = label; });
  }
  $("sim-frontier").replaceChildren();
  const comparison = findRoute(graph, a.nodeId, b.nodeId, "dijkstra");
  currentResult = {
    start: a.name,
    goal: b.name,
    algorithm,
    result,
    astar: bfs ? findRoute(graph, a.nodeId, b.nodeId, "astar") : result,
    ...(bfs ? { bfs: result } : {}),
    dijkstra: comparison,
    blockedEdgeIds: [...blockedEdges],
    source: data.source,
  };
  if (!result.path.length) {
    $("simulation").hidden = false;
    status(
      blockedEdges.size
        ? "Không tìm thấy đường đi với các đoạn đang đóng. Hãy mở lại đoạn đường hoặc chọn điểm khác. Có thể xem mô phỏng quá trình tìm kiếm bên dưới."
        : "Không tìm thấy đường đi. Hai điểm chưa được nối trong dữ liệu OpenStreetMap. Hãy thử địa điểm khác.",
      true,
    );
    return;
  }
  const line = result.path.map((id) => {
    const n = graph.nodes.get(id);
    return [n.lat, n.lng];
  });
  routeLine = line;
  if (line.length > 1) updateCompass(graph.nodes.get(result.path[0]), graph.nodes.get(result.path[1]));
  if (line.length > 1) {
    L.polyline(line, {
      color: "#fff",
      weight: 11,
      opacity: 0.95,
      interactive: false,
    }).addTo(routeLayer);
    L.polyline(line, {
      color: "#1a73e8",
      weight: 6,
      opacity: 1,
      interactive: false,
    }).addTo(routeLayer);
    L.polyline(line, {
      color: "#ffffff",
      weight: 3,
      opacity: 0.9,
      dashArray: "2 16",
      lineCap: "round",
      className: "route-flow",
      interactive: false,
    }).addTo(routeLayer);
  }
  if (place(b.id)) recentPlaces.push(b.id);
  for (const [n, type, label] of [
    [graph.nodes.get(a.nodeId), "start", "A"],
    [graph.nodes.get(b.nodeId), "goal", "B"],
  ])
    L.marker([n.lat, n.lng], {
      icon: L.divIcon({
        className: "",
        html: `<div class="pin ${type}">${label}</div>`,
        iconSize: [25, 25],
        iconAnchor: [12, 12],
      }),
      zIndexOffset: 900,
    }).addTo(routeLayer);
  if (fit && line.length > 1)
    map.fitBounds(L.latLngBounds(line), { padding: [75, 85], maxZoom: 18 });
  else if (fit) map.setView(line[0], 18);
  $("distance").textContent = fmt(result.totalDistance);
  $("duration").textContent =
    result.totalDistance === 0
      ? "0 phút"
      : Math.max(1, Math.ceil(result.totalDistance / 80)) + " phút";
  const minutes = Math.ceil(result.totalDistance / 80);
  $("arrival-time").textContent =
    "Dự kiến đến " +
    new Date(Date.now() + minutes * 60000).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    }) +
    " · đi bộ 4,8 km/h";
  $("route-names").textContent = a.name + " → " + b.name;
  $("arrival-note").textContent = b.entrance
    ? `Tuyến kết thúc tại cổng ${b.name} do quản trị viên đánh dấu. Khoảng cách tuyến bao gồm lối đi bộ tới cổng.`
    : b.arrivalLabel
    ? `Điểm đến: ${b.arrivalLabel}. Đầu tuyến cách điểm chọn ~${a.accessDistance} m (đường thẳng). Tuyến kết thúc trên đường phía trước tòa, chưa bao gồm đoạn đi vào cửa tòa nhà.`
    : `Tuyến đến nút đường gần địa điểm. Đầu tuyến cách điểm chọn ~${a.accessDistance} m; cuối tuyến cách địa điểm ~${b.accessDistance} m (đường thẳng). Đoạn tiếp cận này chưa xác minh và không tính vào khoảng cách tuyến.`;
  $("steps").replaceChildren();
  const segments = buildDirections(graph, result);
  for (const s of segments) {
    if (s.distance >= 25 && s.points.length > 1) {
      const index = Math.floor((s.points.length - 1) / 2);
      const from = s.points[index],
        to = s.points[index + 1];
      const rotation = bearing(
        { lat: from[0], lng: from[1] },
        { lat: to[0], lng: to[1] },
      );
      L.marker([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], {
        interactive: false,
        icon: L.divIcon({
          className: "route-arrow",
          iconSize: [16, 16],
          iconAnchor: [8, 8],
          html: `<span style="transform:rotate(${rotation}deg)">↑</span>`,
        }),
      }).addTo(routeLayer);
    }
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.className = "direction-step";
    button.setAttribute("aria-pressed", "false");
    const icon = document.createElement("span");
    icon.className = "direction-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = {
      start: "↑",
      straight: "↑",
      left: "↰",
      right: "↱",
      uturn: "↶",
      arrival: "⚑",
    }[s.turn];
    const text = document.createElement("span");
    const heading = document.createElement("strong");
    heading.textContent = directionLabels[s.turn];
    const road = document.createElement("small");
    road.textContent = s.turn === "arrival" ? b.arrivalLabel || b.name : s.name;
    text.append(heading, road);
    const distance = document.createElement("span");
    distance.className = "step-distance";
    distance.textContent = s.turn === "arrival" ? "" : fmt(s.distance);
    button.append(icon, text, distance);
    button.onclick = () => {
      playback.pause();
      clearSimulation();
      $("astar-map-card").hidden = true;
      map.invalidateSize({ pan: false });
      lastFrame = null;
      routeLayer.addTo(map);
      stepLayer.clearLayers();
      for (const item of $("steps").querySelectorAll("button"))
        item.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      if (s.points.length > 1) {
        L.polyline(s.points, {
          color: "#174ea6",
          weight: 8,
          interactive: false,
        }).addTo(stepLayer);
        map.fitBounds(s.points, { padding: [65, 65], maxZoom: 19 });
      } else map.setView(s.points[0], 19);
      L.circleMarker(s.points[0], {
        radius: 7,
        color: "white",
        weight: 3,
        fillColor: "#174ea6",
        fillOpacity: 1,
      }).addTo(stepLayer);
      if (window.matchMedia("(max-width: 760px)").matches)
        $("map").scrollIntoView({ block: "center", behavior: "smooth" });
    };
    li.append(button);
    $("steps").append(li);
  }
  if (!segments.length) {
    const li = document.createElement("li");
    li.textContent = "Hai địa điểm ánh xạ vào cùng một nút đường.";
    $("steps").append(li);
  }
  $("metrics").textContent =
    `${bfs ? "BFS" : "A*"}: ${result.expandedNodes} nút · ${result.executionTimeMs.toFixed(2)} ms · ${fmt(result.totalDistance)}. Dijkstra: ${comparison.expandedNodes} nút · ${fmt(comparison.totalDistance)}. ${bfs ? "BFS tối ưu số cạnh, không tối ưu mét." : "Chênh lệch khoảng cách: " + Math.abs(comparison.totalDistance - result.totalDistance).toFixed(6) + " m."}`;
  const reasons = bfs ? explainBfsRoute(result, currentResult.astar, blockedEdges.size) : explainRoute(result, comparison, blockedEdges.size);
  $("route-explanation").replaceChildren(...reasons.map((reason) => {
    const item = document.createElement("li");
    item.textContent = reason;
    return item;
  }));
  $("trace").replaceChildren();
  for (const t of result.trace) {
    const tr = document.createElement("tr");
    for (const value of bfs ? [t.nodeId, t.depth, t.distance.toFixed(1), "—"] : [
      t.nodeId,
      t.g.toFixed(1),
      t.h.toFixed(1),
      t.f.toFixed(1),
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    $("trace").append(tr);
  }
  $("result").hidden = false;
  refreshBuildings();
  if (reveal) $("result").scrollIntoView({ block: "nearest", behavior: "smooth" });
  status(
    result.totalDistance === 0
      ? "Hai điểm dùng chung nút đường; xem lưu ý tiếp cận bên dưới."
      : bfs ? "BFS đã tìm tuyến ít đoạn đường nhất; xem đối chiếu chiều dài với A*." : "Đã tìm được tuyến ngắn nhất trên mạng đường OSM.",
  );
  if (bfs && reveal) {
    $("simulation").hidden = false;
    playback.play();
    revealSimulationMap();
  }
}
const playback = createPlayback({
  delay: () => Number($("sim-speed").value),
  onFrame: drawSimulationFrame,
  onState: ({ index, total, playing }) => {
    $("sim-play").textContent = playing ? "Tạm dừng" : "Chạy";
    $("sim-play").dataset.playing = String(playing);
    $("map-sim-play").textContent = playing ? "Tạm dừng" : "Chạy";
    $("map-sim-next").disabled = !total || index === total - 1;
    $("sim-play").disabled = !total;
    $("sim-next").disabled = !total || index === total - 1;
    $("sim-restart").disabled = !total;
    $("sim-progress").disabled = !total;
    $("sim-progress").max = Math.max(0, total - 1);
    $("sim-progress").value = Math.max(0, index);
    $("sim-step").textContent = `${index + 1} / ${total}`;
  },
});
function pauseSimulation() {
  playback.pause();
  motion.stop();
  $("map").classList.add("search-paused");
}
function drawSimulationFrame(frame, state) {
  $("map").classList.remove("search-paused");
  if (state.index <= simulationIndex) clearSimulation();
  motion.stop();
  lastFrame = frame;
  stepLayer.clearLayers();
  if (map.hasLayer(routeLayer)) map.removeLayer(routeLayer);
  const bfs = currentResult.algorithm === "bfs";
  const frames = currentResult.result.steps;
  for (let i = simulationIndex + 1; i <= state.index; i++) {
    const item = frames[i];
    for (const next of item.relaxations) {
      const key = `${item.nodeId}:${next.nodeId}`;
      if (simulationEdges.has(key)) continue;
      const a = graph.nodes.get(item.nodeId), b = graph.nodes.get(next.nodeId);
      const line = L.polyline([[a.lat, a.lng], [b.lat, b.lng]], {
        color: "#489ac4", weight: 3, opacity: 0.45, interactive: false,
        className: "search-edge",
      }).addTo(simulationLayer);
      simulationEdges.set(key, line);
      const element = line.getElement();
      if (i === state.index && !reducedMotion() && element) {
        const length = element.getTotalLength();
        element.style.setProperty("--edge-length", length);
        element.style.animation = `search-discover ${Math.min(400, Number($("sim-speed").value) * 0.7)}ms ease-out both`;
        element.addEventListener("animationend", () => {
          element.style.removeProperty("animation");
          element.style.removeProperty("--edge-length");
        }, { once: true });
      }
    }
  }
  simulationIndex = state.index;
  const scores = new Map(currentResult.result.trace.slice(0, state.index + 1).map((item) => [item.nodeId, item]));
  for (const item of frame.open) scores.set(item.nodeId, item);
  scores.set(frame.nodeId, frame);
  const labels = new Set([frame.nodeId, ...frame.open.slice(0, 3).map((item) => item.nodeId)]);
  const visible = new Map(frame.closed.map((id) => [id, { color: "#8058a5", radius: 4 }]));
  for (const item of frame.open) visible.set(item.nodeId, { color: "#268ad0", radius: 5 });
  visible.set(frame.nodeId, { color: "#db9b00", radius: 8 });
  for (const [id, style] of visible) {
    const node = graph.nodes.get(id), values = scores.get(id);
    let entry = simulationNodes.get(id);
    if (!entry) {
      const marker = L.circleMarker([node.lat, node.lng], { color: "white", weight: 1.5, fillOpacity: 0.95 }).addTo(simulationLayer);
      entry = { marker };
      simulationNodes.set(id, entry);
    }
    const signature = `${style.color}:${style.radius}`;
    if (entry.style !== signature) {
      entry.marker.setStyle({ fillColor: style.color }).setRadius(style.radius);
      entry.style = signature;
    }
    const text = bfs ? `Lớp ${values.depth} · ${values.distance.toFixed(1)} m` : `g ${values.g.toFixed(1)} · h ${values.h.toFixed(1)} · f ${values.f.toFixed(1)} m`;
    const labelKey = `${labels.has(id)}:${id === frame.nodeId}:${text}`;
    if (entry.label !== labelKey) {
      const label = document.createElement("span"), name = document.createElement("strong"), costs = document.createElement("span");
      name.textContent = `Nút ${id}`;
      costs.textContent = text;
      label.append(name, costs);
      entry.marker.unbindTooltip().bindTooltip(label, {
        permanent: labels.has(id), direction: id === frame.nodeId ? "bottom" : "top",
        className: "node-cost-label", offset: [0, id === frame.nodeId ? 12 : -7],
      });
      entry.label = labelKey;
    }
  }
  const points = frame.path.map((id) => { const n = graph.nodes.get(id); return [n.lat, n.lng]; });
  if (!simulationPath) simulationPath = L.polyline([], { color: "#db9b00", weight: 4, opacity: 0.9, interactive: false }).addTo(simulationLayer);
  simulationPath.setLatLngs(frame.finished ? [] : points);
  const focused = graph.nodes.get(frame.nodeId);
  if (!simulationCursor) simulationCursor = L.circleMarker([focused.lat, focused.lng], {
    radius: 7, color: "white", weight: 3, fillColor: "#f8a414", fillOpacity: 1,
    interactive: false, className: "search-cursor",
  }).addTo(simulationLayer);
  const parent = graph.nodes.get(frame.path.at(-2)) || focused;
  updateCompass(parent, focused);
  motion.start(reducedMotion() ? 0 : Math.min(600, Number($("sim-speed").value) * 0.75), (progress) => {
    simulationCursor?.setLatLng([
      parent.lat + (focused.lat - parent.lat) * progress,
      parent.lng + (focused.lng - parent.lng) * progress,
    ]);
  });
  if (frame.finished && !frame.noRoute) routeLayer.addTo(map);
  $("sim-caption").textContent = frame.finished
    ? frame.noRoute ? "Đã xét hết các nút có thể tới, không tìm thấy đường đi."
      : bfs ? "BFS đã đến đích với số cạnh ít nhất." : "Đã đến nút đích và truy vết tuyến ngắn nhất."
    : `${bfs ? "BFS" : "A*"} đang xét nút ${frame.nodeId}: ${frame.open.length} nút chờ, ${frame.closed.length} nút đã xét.`;
  $("sim-values").textContent = bfs
    ? `Độ sâu ${frame.depth} cạnh · ${frame.distance.toFixed(1)} m · ${frame.open.length} nút trong FIFO.`
    : `g = ${frame.g.toFixed(1)} m · h = ${frame.h.toFixed(1)} m · f = ${frame.f.toFixed(1)} m`;
  $("sim-reason").textContent = explainFrame(frame);
  $("astar-map-card").hidden = false;
  $("astar-map-card").classList.toggle("bfs-card", bfs);
  $("astar-node").textContent = `${bfs ? "BFS" : "A*"} · Bước ${state.index + 1}/${state.total} · Nút ${frame.nodeId}`;
  const metrics = bfs ? [frame.depth + " cạnh", String(frame.open.length), frame.distance.toFixed(1) + " m"] : [frame.g, frame.h, frame.f].map((n) => n.toFixed(1) + " m");
  ["g", "h", "f"].forEach((key, index) => { $("astar-" + key).textContent = metrics[index]; });
  $("astar-choice").textContent = bfs
    ? frame.finished ? (frame.noRoute ? "Không có tuyến tới đích." : "Tới đích với ít cạnh nhất. Không tối ưu chiều dài mét.") : "Lấy đầu hàng FIFO; thêm các nút mới vào cuối hàng."
    : frame.finished ? (frame.noRoute ? "Không có tuyến tới đích." : "Đã tới đích · h = 0 · f = tổng chiều dài tuyến.") : "Chọn f nhỏ nhất trong hàng chờ trước bước này.";
  map.invalidateSize({ pan: false });
  map.panInside([focused.lat, focused.lng], {
    paddingTopLeft: [100, 165],
    paddingBottomRight: [120, Math.min(map.getSize().y - 210, $("astar-map-card").offsetHeight + 165)],
    animate: !reducedMotion(), duration: 0.25,
  });
  $("sim-frontier").replaceChildren();
  frame.open.forEach((item, index) => {
    const tr = document.createElement("tr");
    const values = bfs ? [item.nodeId, item.depth, item.distance.toFixed(1), index + 1] : [item.nodeId, item.g.toFixed(1), item.h.toFixed(1), item.f.toFixed(1)];
    for (const value of values) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    $("sim-frontier").append(tr);
  });
}

function syncNetworkVisibility() {
  if (!map || !networkLayer) return;
  if (networkVisible || mapMode === "closures") networkLayer.addTo(map);
  else map.removeLayer(networkLayer);
}
function setMapMode(mode) {
  if (mode) playback.pause();
  mapMode = mode;
  $("pick-start").setAttribute("aria-pressed", String(mode === "start"));
  $("pick-start").textContent =
    mode === "start" ? "Hủy chọn điểm đầu" : "Chọn điểm đầu trên bản đồ";
  $("edit-closures").setAttribute("aria-pressed", String(mode === "closures"));
  $("edit-closures").textContent =
    mode === "closures" ? "Xong chọn đường" : "Chọn đoạn đường";
  $("map").classList.toggle("picking", Boolean(mode));
  $("map-mode-hint").hidden = !mode;
  $("map-mode-text").textContent =
    mode === "start"
      ? "Bấm một vị trí trong khuôn viên để chọn điểm đầu."
      : "Bấm vào đoạn đường để đóng hoặc mở lại.";
  syncNetworkVisibility();
  if (networkLayer) refreshRoadLayers();
  if (mode && window.matchMedia("(max-width: 760px)").matches)
    $("map").scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
}
function syncPickedMarker() {
  if (!pickedMarker || !map) return;
  if ($("start").value === "map") pickedMarker.addTo(map);
  else pickedMarker.remove();
}
function selectMapStart(point) {
  const near = nearestNode(baseGraph, point);
  if (!near.node || near.distance > 150) {
    status(
      "Điểm chọn cách mạng đường hơn 150 m. Hãy chọn gần đường trong khuôn viên.",
      true,
    );
    return;
  }
  mapStart = {
    name: "Điểm chọn trên bản đồ",
    nodeId: near.node.id,
    accessDistance: Math.round(near.distance),
    lat: point.lat,
    lng: point.lng,
  };
  if (!$("start").querySelector('option[value="map"]'))
    $("start").add(new Option(mapStart.name, "map"));
  $("start").value = "map";
  pickedMarker?.remove();
  pickedMarker = L.marker(point, {
    icon: L.divIcon({
      className: "",
      html: '<div class="pin start">P</div>',
      iconSize: [25, 25],
      iconAnchor: [12, 12],
    }),
  })
    .addTo(map)
    .bindPopup(
      `Điểm đầu đã chọn · cách nút đường ${fmt(near.distance)} (đường thẳng, chưa xác minh lối tiếp cận).`,
    );
  map.closePopup();
  setMapMode("");
  reset();
  status(
    `Đã chọn điểm đầu trên bản đồ, cách nút đường ${fmt(near.distance)}. Bấm Tìm đường để xem tuyến.`,
  );
}
function edgeKey(edge) {
  return [edge.from, edge.to].sort().join(":");
}
function refreshRoadLayers() {
  networkLayer.clearLayers();
  closureLayer.clearLayers();
  const groups = new Map();
  for (const edge of data.edges) {
    const key = edgeKey(edge);
    if (groups.has(key)) continue;
    groups.set(key, edge);
    const a = baseGraph.nodes.get(edge.from),
      b = baseGraph.nodes.get(edge.to),
      points = [
        [a.lat, a.lng],
        [b.lat, b.lng],
      ];
    const closed = !edge.walkable || blockedEdges.has(edge.id);
    const line = L.polyline(points, {
      color: closed
        ? "#c44343"
        : mapMode === "closures"
          ? "#2879a4"
          : "#c64c83",
      weight: mapMode === "closures" ? 8 : 3,
      opacity: 0.8,
    });
    line.bindTooltip(
      tooltipText(
        `${edge.name} · ${fmt(edge.distance)}${closed ? " · đang đóng" : ""}`,
      ),
    );
    line.on("click", () => {
      if (mapMode === "closures") toggleClosure(edge);
    });
    line.addTo(networkLayer);
    if (closed)
      L.polyline(points, {
        color: "#c44343",
        weight: 6,
        dashArray: "5 5",
        interactive: false,
      }).addTo(closureLayer);
  }
  const closedGroups = [...groups.values()].filter(
    (edge) => !edge.walkable || blockedEdges.has(edge.id),
  );
  $("closure-count").textContent = closedGroups.length;
  $("reset-closures").disabled = !blockedEdges.size;
  $("closures-list").replaceChildren();
  for (const edge of closedGroups) {
    const li = document.createElement("li"),
      name = document.createElement("button"),
      open = document.createElement("button");
    name.className = "closure-name";
    name.textContent = `${edge.name} · ${fmt(edge.distance)}`;
    name.onclick = () => {
      const a = baseGraph.nodes.get(edge.from),
        b = baseGraph.nodes.get(edge.to);
      map.fitBounds(
        [
          [a.lat, a.lng],
          [b.lat, b.lng],
        ],
        { maxZoom: 19, padding: [70, 70] },
      );
    };
    open.className = "text-button";
    open.textContent = "Mở lại";
    open.disabled = !edge.walkable;
    if (!edge.walkable) open.textContent = "Quản trị đóng";
    open.setAttribute(
      "aria-label",
      `Mở lại ${edge.name} ${fmt(edge.distance)}`,
    );
    open.onclick = () => toggleClosure(edge);
    li.append(name, open);
    $("closures-list").append(li);
  }
}
function toggleClosure(edge) {
  if (!edge.walkable) {
    status("Đoạn đường này đã được đóng trong dữ liệu quản trị.", true);
    return;
  }
  const key = edgeKey(edge),
    closing = !blockedEdges.has(edge.id);
  for (const item of data.edges.filter((item) => edgeKey(item) === key))
    closing ? blockedEdges.add(item.id) : blockedEdges.delete(item.id);
  updateClosures(closing ? "Đã đóng đoạn đường." : "Đã mở lại đoạn đường.");
}
function updateClosures(message) {
  const hadResult = Boolean(currentResult);
  graph = prepareGraph(data, blockedEdges);
  reset();
  refreshRoadLayers();
  if (hadResult) {
    const mode = mapMode;
    renderRoute();
    setMapMode(mode);
    if (currentResult?.result.path.length)
      status(message + " Tuyến đã được tính lại theo trạng thái đường mới.");
  } else status(message + " Bấm Tìm đường để tính tuyến.");
}
function cachedMap({ allowStale = false } = {}) {
  try {
    const saved = JSON.parse(localStorage.getItem("campus:" + service.connection.url));
    if (!saved?.revision || (!allowStale && Date.now() - saved.time > 86400000)) return null;
    validateDataset(saved.data);
    return saved;
  } catch {
    return null;
  }
}
function rememberMap(snapshot) {
  try {
    localStorage.setItem("campus:" + service.connection.url,
      JSON.stringify({ data: snapshot.data, revision: snapshot.revision, time: Date.now() }));
  } catch {
    return;
  }
}
async function init(snapshot = null, live = false) {
  try {
    service ??= await createDataService();
    const cached = snapshot ? null : cachedMap();
    if (!snapshot && !cached) {
      try {
        snapshot = await service.load();
      } catch (error) {
        // Mất mạng: dùng bản đã lưu dù cũ hơn một ngày, nếu có.
        snapshot = cachedMap({ allowStale: true });
        if (!snapshot) throw error;
        status("Đang ngoại tuyến: hiển thị bản đồ đã lưu trên máy.");
      }
    }
    snapshot ??= cached;
    const previous = live && map ? { start: $("start").value, goal: $("goal").value, center: map.getCenter(), zoom: map.getZoom(), background: document.querySelector('.basemap-switch [aria-pressed="true"]')?.id.replace("basemap-", ""), routed: Boolean(currentResult), simulation: !$("simulation").hidden, playing: $("sim-play").dataset.playing === "true" } : null;
    if (live) {
      setMapMode("");
      reset();
      map?.remove();
      map = null;
      markers.clear();
      buildingLayers.clear();
      refreshBuildings = () => {};
    }
    data = snapshot.data;
    if (!data)
      throw Error(
        "Chưa có dữ liệu trên Supabase. Quản trị viên cần nhập bản đồ tại /admin.html",
      );
    data = withEntrances(data);
    baseGraph = prepareGraph(data);
    blockedEdges = new Set([...blockedEdges].filter((id) => data.edges.some((edge) => edge.id === id)));
    graph = prepareGraph(data, blockedEdges);
    options();
    if (previous) {
      for (const [kind, point] of [["map", mapStart], ["gps", currentGps?.point]]) {
        if (!point) continue;
        const near = kind === "gps" ? gpsStart(point) : nearestNode(baseGraph, point);
        if (!near.node || near.distance > 150) {
          if (kind === "map") mapStart = null;
          else currentGps = null;
          continue;
        }
        if (kind === "gps") currentGps = { ...near, point };
        else mapStart = { ...point, nodeId: near.node.id, accessDistance: Math.round(near.distance) };
        $("start").add(new Option(kind === "gps" ? "Vị trí của tôi" : mapStart.name, kind));
      }
      for (const key of ["start", "goal"]) if ([...$(key).options].some((item) => item.value === previous[key])) $(key).value = previous[key];
    }
    map = L.map("map", { zoomControl: false, attributionControl: true });
    L.control.zoom({ position: "topright" }).addTo(map);
    L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);
    const tiles = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    );
    const satellite = L.tileLayer(
      "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution:
          'Ảnh © <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri World Imagery</a>, Maxar, Earthstar Geographics, GIS User Community; dữ liệu © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    );
    const backgrounds = { diagram: L.layerGroup(), street: tiles, satellite };
    let activeBackground = "diagram";
    for (const [name, layer] of Object.entries(backgrounds)) {
      let warned = false;
      layer.on("tileerror", () => {
        if (!warned && activeBackground === name) {
          warned = true;
          status(
            name === "satellite"
              ? "Không tải được một số ảnh vệ tinh. Kiểm tra Internet hoặc chuyển sang Đường phố. Tìm đường vẫn hoạt động."
              : "Bản đồ nền cần kết nối Internet. Dữ liệu khuôn viên và tìm đường vẫn hoạt động.",
          );
        }
      });
    }
    backgrounds.diagram.addTo(map);
    $("map").closest(".map-panel").classList.add("diagram");
    const contextShapes = [];
    const boundary = L.polygon(data.boundary, {
      color: "#377c9c",
      weight: 2,
      fillColor: "#d5e6db",
      fillOpacity: 0,
      dashArray: "7 5",
    }).addTo(map);
    contextShapes.push({
      layer: boundary,
      diagram: { fillOpacity: 0, color: "#377c9c" },
      normal: { fillOpacity: 0.22, color: "#377c9c" },
      imagery: { fillOpacity: 0, color: "#8de4f0" },
    });
    for (const f of data.features) {
      const location = data.places.find((p) => String(p.id) === String(f.id));
      const diagramColor =
        location?.category === "Thư viện"
          ? "#bca4df"
          : location?.category === "Thể thao" || f.kind === "sport"
            ? "#abd6bf"
            : f.kind === "water"
              ? "#9dd7e6"
              : "#f1caac";
      const color =
        f.kind === "water"
          ? "#85c6de"
          : f.kind === "sport"
            ? "#add3ac"
            : "#c8d5de";
      const shape = L.polygon(f.points, {
        fillColor: diagramColor,
        fillOpacity: 1,
        color: "#ffffff",
        weight: 2,
        interactive: Boolean(location),
      }).addTo(map);
      contextShapes.push({
        layer: shape,
        normal: {
          fillOpacity: 0.65,
          fillColor: color,
          color: "#92a7b5",
          weight: 1,
        },
        diagram: {
          fillOpacity: 1,
          fillColor: diagramColor,
          color: "#ffffff",
          weight: 2,
        },
        imagery: { fillOpacity: 0, color: "#ffffff", opacity: 0.6 },
      });
      if (location) buildingLayers.set(location.id, { shape });
    }
    for (const r of data.roads) {
      const road = L.polyline(r.points, {
        color: "#dce5ea",
        weight: 8,
        opacity: 0.85,
        interactive: false,
      }).addTo(map);
      contextShapes.push({
        layer: road,
        normal: { opacity: 0.85, weight: 5, color: "#ffffff" },
        diagram: { opacity: 1, weight: 8, color: "#dce5ea" },
        imagery: { opacity: 0.45, weight: 2, color: "#ffffff" },
      });
    }
    function switchBackground(name) {
      if (name === activeBackground) return;
      backgrounds[activeBackground].remove();
      activeBackground = name;
      backgrounds[name].addTo(map);
      $("map")
        .closest(".map-panel")
        .classList.toggle("satellite", name === "satellite");
      $("map")
        .closest(".map-panel")
        .classList.toggle("diagram", name === "diagram");
      for (const shape of contextShapes)
        shape.layer.setStyle(
          name === "diagram"
            ? { ...(shape.diagram || shape.normal), opacity: 1 }
            : name === "satellite"
              ? shape.imagery
              : { ...shape.normal, opacity: shape.normal.opacity ?? 1 },
        );
      for (const key of Object.keys(backgrounds))
        $("basemap-" + key).setAttribute("aria-pressed", String(key === name));
      refreshBuildings();
    }
    refreshBuildings = () => {
      for (const [id, item] of buildingLayers) {
        const isStart = id === $("start").value;
        const isGoal = id === $("goal").value;
        const selected = isStart || isGoal;
        item.shape.setStyle({
          color: selected
            ? isGoal
              ? "#d93025"
              : "#1a73e8"
            : activeBackground === "diagram"
              ? "#fff"
              : activeBackground === "satellite"
                ? "#fff"
                : "#92a7b5",
          weight: selected ? 3 : activeBackground === "diagram" ? 2 : 1,
        });
      }
    };
    for (const key of Object.keys(backgrounds)) {
      $("basemap-" + key).disabled = false;
      $("basemap-" + key).onclick = () => switchBackground(key);
    }
    networkLayer = L.layerGroup();
    closureLayer = L.layerGroup().addTo(map);
    simulationLayer = L.layerGroup().addTo(map);
    refreshRoadLayers();
    routeLayer = L.layerGroup().addTo(map);
    stepLayer = L.layerGroup().addTo(map);
    $("fit-route").onclick = () => {
      playback.pause();
    clearSimulation();
      $("astar-map-card").hidden = true;
      map.invalidateSize({ pan: false });
      lastFrame = null;
      routeLayer.addTo(map);
      stepLayer.clearLayers();
      for (const item of $("steps").querySelectorAll("button"))
        item.setAttribute("aria-pressed", "false");
      if (routeLine.length > 1)
        map.fitBounds(routeLine, { padding: [75, 85], maxZoom: 18 });
      else if (routeLine.length) map.setView(routeLine[0], 18);
      if (window.matchMedia("(max-width: 760px)").matches)
        $("map").scrollIntoView({ block: "center", behavior: "smooth" });
    };
    map.on("click", (e) => {
      if (mapMode === "start") selectMapStart(e.latlng);
    });
    for (const p of data.places) {
      const marker = L.circleMarker([p.lat, p.lng], {
        radius: 5,
        color: "white",
        weight: 2,
        fillColor: "#073b55",
        fillOpacity: 1,
      }).addTo(map);
      marker.bindTooltip(
        tooltipText((p.mapLabel || title(p)).split(" · ")[0]),
        {
          permanent: true,
          interactive: true,
          direction: "center",
          offset: [0, 0],
          className: "map-label",
        },
      );
      const createPopup = () => {
        const popup = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = p.name;
        popup.className = "place-card";
        const photo = safeImageUrl(p.photo);
        if (photo) {
          const img = document.createElement("img");
          img.src = photo;
          img.alt = "Ảnh " + p.name;
          img.loading = "lazy";
          img.referrerPolicy = "no-referrer";
          popup.append(img);
        }
        const description = document.createElement("div");
        description.className = "place-card-body";
        const facts = [
          p.category,
          Number.isInteger(p.floors) ? p.floors + " tầng" : null,
          p.hours ? "Mở cửa " + p.hours : null,
        ].filter(Boolean);
        const meta = document.createElement("small");
        meta.textContent = facts.join(" · ");
        description.append(meta);
        if (p.description) {
          const text = document.createElement("p");
          text.textContent = p.description;
          description.append(text);
        }
        if (p.arrivalLabel) {
          const arrival = document.createElement("small");
          arrival.textContent = "Lối vào: " + p.arrivalLabel;
          description.append(arrival);
        }
        const actions = document.createElement("div");
        actions.className = "popup-actions";
        for (const [which, label] of [
          ["start", "Đi từ đây"],
          ["goal", "Đến đây"],
        ]) {
          const button = document.createElement("button");
          button.textContent = label;
          button.onclick = () => {
            choose(p.id, which);
            map.closePopup();
            if (which === "goal") renderRoute();
          };
          actions.append(button);
        }
        const share = document.createElement("button");
        share.className = "ghost";
        share.textContent = "Chia sẻ · QR";
        share.onclick = () => {
          map.closePopup();
          openShare(p);
        };
        const star = document.createElement("button");
        star.className = "ghost";
        const syncStar = () => {
          const saved = favoritePlaces.has(p.id);
          star.textContent = saved ? "★ Đã lưu" : "☆ Lưu";
          star.setAttribute("aria-pressed", String(saved));
        };
        syncStar();
        star.onclick = () => {
          favoritePlaces.toggle(p.id);
          syncStar();
          list();
        };
        actions.append(share, star);
        popup.append(strong, description, actions);
        return popup;
      };
      // Chừa chỗ cho các khung nổi ở góc trên (tên trường, lớp bản đồ) và thanh dẫn đường.
      const popupOptions = { autoPanPaddingTopLeft: [16, 190], autoPanPaddingBottomRight: [70, 110] };
      marker.bindPopup(createPopup(), popupOptions);
      const building = buildingLayers.get(p.id);
      if (building) building.shape.bindPopup(createPopup(), popupOptions);
      markers.set(p.id, marker);
    }
    refreshBuildings();
    map.fitBounds(data.boundary, { padding: [35, 70] });
    for (const p of data.places) {
      const marker = markers.get(p.id);
      const label = marker.getTooltip()?.getElement();
      if (label) {
        label.setAttribute("role", "button");
        label.setAttribute("tabindex", "0");
        label.setAttribute("aria-label", "Xem " + title(p));
        label.onclick = (event) => {
          event.stopPropagation();
          marker.openPopup();
        };
        label.onkeydown = (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            marker.openPopup();
          }
        };
      }
      const building = buildingLayers.get(p.id);
      const element = building?.shape.getElement();
      if (!element) continue;
      element.setAttribute("role", "button");
      element.setAttribute("tabindex", "0");
      element.setAttribute("aria-label", "Chọn " + title(p));
      element.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          building.shape.openPopup();
        }
      });
    }
    $("data-count").textContent =
      data.places.length + " địa điểm · " + data.nodes.length + " nút";
    renderFilters();
    list();
    status("Chọn hai địa điểm hoặc bấm vào điểm trên bản đồ.");
    showNotices();
    map.on("zoomend moveend resize", declutterLabels);
    declutterLabels();
    $("find").disabled = false;
    $("gps").disabled = false;
    $("pick-start").disabled = false;
    $("edit-closures").disabled = false;
    if (previous) {
      if (previous.background) switchBackground(previous.background);
      map.setView(previous.center, previous.zoom);
      if (gpsMarker && stopTracking) {
        gpsAccuracy.addTo(map);
        gpsMarker.addTo(map);
      }
      syncPickedMarker();
      if (previous.routed) {
        const valid = $("start").value === previous.start && $("goal").value === previous.goal;
        if (valid) {
          renderRoute({ fit: false, reveal: false });
          if (previous.simulation) {
            $("simulation").hidden = false;
            playback.restart();
            if (previous.playing) playback.play();
          }
          if (currentResult?.result.path.length) status("Dữ liệu vừa cập nhật. Tuyến và các bước tìm kiếm đã được tính lại.");
        } else status("Dữ liệu vừa cập nhật; điểm đã chọn không còn hợp lệ. Hãy chọn lại hai điểm.", true);
      }
    }
    if (!previous) applyRouteParams();
    if (!cached) rememberMap(snapshot);
    if (!liveSync) startLiveUpdates(snapshot.revision, Boolean(cached));
  } catch (error) {
    if (live) throw error;
    status(
      "Không khởi tạo được bản đồ: " + error.message + ". Hãy tải lại trang.",
      true,
    );
  }
}
function startLiveUpdates(revision, checkingCache) {
  if (checkingCache) $("live-status").textContent = "Đang hiển thị bản đã lưu và kiểm tra cập nhật…";
  liveSync = createLiveSync({
    load: async (known) => {
      if (!checkingCache) return service.loadIfChanged(known);
      const latest = await service.load();
      if (!latest.data) throw Error("Thiếu dữ liệu bản đồ");
      checkingCache = false;
      if (latest.revision === known) rememberMap(latest);
      return latest;
    },
    subscribe: (change, state) => subscribeToCampus(service, change, state),
    revision,
    onData: (snapshot) => init(snapshot, true),
    onState: (state) => {
      if (checkingCache) {
        if (state === "error") $("live-status").textContent = "Đang dùng bản đã lưu. Chưa kiểm tra được cập nhật.";
        return;
      }
      $("live-status").dataset.state = state;
      $("live-status").textContent = state === "live" ? "● Đang nhận cập nhật trực tiếp" : state === "error" ? "● Mất kết nối cập nhật · sẽ thử lại" : "● Đang kết nối lại · kiểm tra dự phòng mỗi 30 giây";
    },
  });
  if (checkingCache) void liveSync.refresh();
}
window.addEventListener("online", () => liveSync?.refresh());
document.addEventListener("visibilitychange", () => { if (!document.hidden) liveSync?.refresh(); });
window.addEventListener("pagehide", (event) => { if (!event.persisted) liveSync?.stop(); });
$("pick-start").onclick = () => {
  if (!map) return;
  setMapMode(mapMode === "start" ? "" : "start");
  if (mapMode)
    status(
      "Bấm vào vị trí gần đường trên bản đồ để chọn điểm đầu. Nhấn Esc để hủy.",
    );
};
$("edit-closures").onclick = () => {
  if (!map) return;
  setMapMode(mapMode === "closures" ? "" : "closures");
  if (mapMode)
    status(
      "Bấm vào một đoạn đường màu xanh để đóng; bấm đoạn đỏ để mở lại. Nhấn Esc để thoát.",
    );
};
$("reset-closures").onclick = () => {
  blockedEdges.clear();
  updateClosures("Đã mở lại tất cả các đoạn đường.");
};
$("cancel-map-mode").onclick = () => setMapMode("");
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setMapMode("");
});
$("sim-play").onclick = () =>
  $("sim-play").dataset.playing === "true" ? pauseSimulation() : playback.play();
$("sim-next").onclick = () => playback.next();
$("sim-restart").onclick = () => playback.restart();
$("sim-progress").oninput = () =>
  playback.seek(Number($("sim-progress").value));
$("sim-close").onclick = () => {
  playback.pause();
  clearSimulation();
  routeLayer.addTo(map);
  $("simulation").hidden = true;
  $("astar-map-card").hidden = true;
  map.invalidateSize({ pan: false });
  lastFrame = null;
};
$("astar-card-close").onclick = () => $("sim-close").click();
$("map-sim-play").onclick = () => $("sim-play").click();
$("map-sim-next").onclick = () => playback.next();
$("map-sim-end").onclick = () => playback.seek(currentResult.result.steps.length - 1);
$("show-simulation").onclick = () => {
  $("simulation").hidden = false;
  if (!lastFrame) playback.restart();
  else $("astar-map-card").hidden = false;
  revealSimulationMap();
};
function revealSimulationMap() {
  if (window.matchMedia("(max-width: 760px)").matches)
    $("map").scrollIntoView({ block: "start", behavior: reducedMotion() ? "instant" : "smooth" });
}
$("algorithm").onchange = () => {
  const bfs = $("algorithm").value === "bfs";
  $("algorithm-note").textContent = bfs ? "BFS duyệt từng lớp bằng FIFO, tìm tuyến ít cạnh nhất; không tối ưu chiều dài mét." : "A* ưu tiên f = g + h để tìm tuyến ngắn nhất theo mét.";
  if (currentResult) renderRoute();
};
$("compass").onclick = () => {
  status("La bàn: kim đỏ chỉ Bắc, kim xanh chỉ hướng đoạn đường đang xét. Bản đồ luôn giữ Bắc ở trên.");
};
$("find").disabled = true;
$("gps").disabled = true;
$("route-form").onsubmit = (e) => {
  e.preventDefault();
  try {
    renderRoute();
  } catch (err) {
    status(err.message, true);
  }
};
for (const id of ["start", "goal"])
  $(id).onchange = () => {
    const hadRoute = Boolean(currentResult);
    setMapMode("");
    syncPickedMarker();
    reset();
    if (hadRoute) renderRoute();
    else status("Đã đổi địa điểm. Bấm Tìm đường để cập nhật tuyến.");
  };
$("search").oninput = () => {
  if (!data) return;
  reset();
  status("Chọn điểm đến trong kết quả tìm kiếm rồi bấm Tìm đường.");
  list();
};
$("filters").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || !data) return;
  filter = b.dataset.filter;
  for (const item of $("filters").querySelectorAll("button"))
    item.classList.toggle("active", item === b);
  list();
};
$("swap").onclick = () => {
  if (!data) return;
  if (["gps", "map"].includes($("start").value)) {
    status(
      "Vị trí GPS và điểm chọn trên bản đồ chỉ dùng làm điểm bắt đầu. Hãy chọn địa điểm trong danh sách để đổi chiều.",
      true,
    );
    return;
  }
  const a = $("start").value,
    b = $("goal").value;
  $("search").value = "";
  list();
  $("start").value = b;
  $("goal").value = a;
  syncPickedMarker();
  reset();
};
$("clear").onclick = () => {
  reset();
  status("Đã xóa tuyến. Bạn có thể chọn địa điểm khác.");
};
$("fit").onclick = () => map?.fitBounds(data.boundary, { padding: [35, 70] });
$("network").onclick = () => {
  if (!map) return;
  networkVisible = !networkVisible;
  syncNetworkVisibility();
  $("network").setAttribute("aria-pressed", String(networkVisible));
};
function discardGpsStart() {
  currentGps = null;
  const opt = $("start").querySelector('option[value="gps"]');
  if (opt) {
    const used = $("start").value === "gps";
    opt.remove();
    if (used) reset();
  }
}
// Điểm xuất phát cho vị trí GPS: khi đang đứng trong một tòa nhà, dùng lối vào
// của chính tòa đó thay vì nút đường ngoài trời gần nhất (thường là con đường
// phía trước tòa nhà).
function gpsStart(point) {
  const inside = placeAt(data, point);
  const node = inside && baseGraph.nodes.get(inside.nodeId);
  if (node) return { node, distance: 0, inside };
  return { ...nearestNode(baseGraph, point), inside: null };
}
function drawGps({ lat, lng, accuracy }) {
  if (!gpsMarker) {
    gpsAccuracy = L.circle([lat, lng], {
      radius: accuracy,
      color: "#1678df",
      weight: 1,
      fillColor: "#1678df",
      fillOpacity: 0.12,
      interactive: false,
    });
    gpsMarker = L.circleMarker([lat, lng], {
      radius: 8,
      fillColor: "#1678df",
      fillOpacity: 1,
      color: "white",
      weight: 3,
    }).bindPopup("");
  }
  gpsAccuracy.setLatLng([lat, lng]).setRadius(accuracy).addTo(map);
  gpsMarker.setLatLng([lat, lng]).addTo(map);
}
function stopGps(message) {
  stopTracking?.();
  stopTracking = null;
  gpsMarker?.remove();
  gpsAccuracy?.remove();
  $("gps").textContent = "◎ Vị trí của tôi";
  $("gps").setAttribute("aria-pressed", "false");
  if (message) status(message);
}
function onGpsUpdate(fix) {
  if (!stopTracking || !map) return;
  const point = { lat: fix.lat, lng: fix.lng },
    accuracy = fix.accuracy;
  drawGps(fix);
  gpsHadFix = true;
  if (!centeredOnGps) {
    map.setView([point.lat, point.lng], accuracy > 150 ? 15 : 19);
    centeredOnGps = true;
  }
  const near = gpsStart(point);
  gpsMarker.setPopupContent(
    (near.inside ? "Bạn đang ở trong " + title(near.inside) + " · " : "Vị trí thiết bị · ") +
      "sai số khoảng " + Math.round(accuracy) + " m",
  );
  if (accuracy > 150) {
    discardGpsStart();
    status(
      "Đang theo dõi vị trí nhưng sai số khoảng " +
        fmt(accuracy) +
        ", chưa đủ chính xác để chọn đường. Hãy đứng gần cửa sổ hoặc ra ngoài trời ít phút, hoặc chọn điểm đầu thủ công.",
      true,
    );
    $("location-help").hidden = false;
    return;
  }
  if (!near.node || near.distance > 150) {
    discardGpsStart();
    status(
      "Đang theo dõi vị trí (sai số khoảng " +
        Math.round(accuracy) +
        " m). Vị trí nằm ngoài mạng đường khuôn viên (cách " +
        fmt(near.distance) +
        ").",
      true,
    );
    return;
  }
  $("location-help").hidden = true;
  const previousNode = currentGps?.node.id;
  currentGps = { ...near, point };
  if (!$("start").querySelector('option[value="gps"]'))
    $("start").add(new Option("Vị trí của tôi", "gps"));
  if (!previousNode) {
    $("start").value = "gps";
    syncPickedMarker();
    reset();
  } else if (
    $("start").value === "gps" &&
    currentResult &&
    previousNode !== near.node.id
  )
    renderRoute({ fit: false, reveal: false });
  updateNavigation(point, accuracy);
  if (filter === "near") list();
  if ($("start").value === "gps" && currentResult) return;
  status(
    (near.inside
      ? "Bạn đang ở trong " + title(near.inside) + "; tuyến sẽ bắt đầu từ lối vào của tòa. "
      : "Điểm đường gần nhất cách " + fmt(near.distance) + ". ") +
      "Đang theo dõi trực tiếp, sai số khoảng " +
      Math.round(accuracy) +
      " m.",
  );
}
$("gps").onclick = () => {
  if (stopTracking) {
    discardGpsStart();
    stopGps("Đã dừng theo dõi vị trí.");
    return;
  }
  setMapMode("");
  centeredOnGps = gpsHadFix = false;
  $("location-help").hidden = true;
  $("gps").textContent = "◉ Dừng theo dõi vị trí";
  $("gps").setAttribute("aria-pressed", "true");
  status("Đang lấy vị trí. Nếu trình duyệt hỏi, hãy cho phép truy cập Vị trí.");
  const watch = {};
  stopTracking = () => watch.stop?.();
  watch.stop = watchDevicePosition({
    geolocation: navigator.geolocation,
    secureContext: window.isSecureContext,
    onUpdate: onGpsUpdate,
    onError: (error) => {
      // Mất tín hiệu tạm thời khi đã có vị trí (hay gặp trong nhà): giữ vị trí
      // cũ và tiếp tục chờ; chỉ dừng khi quyền vị trí bị thu hồi.
      if (gpsHadFix && error.code !== 1) {
        status("Tạm mất tín hiệu vị trí, đang giữ vị trí gần nhất và chờ tín hiệu mới…");
        return;
      }
      discardGpsStart();
      stopGps();
      status(locationErrorMessage(error), true);
      $("location-help").hidden = false;
      $("location-help").open = true;
    },
  });
};
$("download").onclick = () => {
  if (!currentResult) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(currentResult, null, 2)], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "vmu-ket-qua-astar.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("about").onclick = () => $("info-dialog").showModal();
$("close-info").onclick = () => $("info-dialog").close();
init();

function declutterLabels() {
  if (!map) return;
  const priority = new Set([$("start").value, $("goal").value]);
  const rects = [];
  const elements = new Map();
  for (const [id, marker] of markers) {
    const el = marker.getTooltip()?.getElement();
    if (!el) continue;
    el.classList.remove("label-hidden");
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    elements.set(id, el);
    rects.push({ id, left: r.left, right: r.right, top: r.top, bottom: r.bottom, priority: priority.has(id) ? 1 : 0 });
  }
  const visible = visibleLabels(rects);
  for (const [id, el] of elements) el.classList.toggle("label-hidden", !visible.has(id));
}
function showNotices() {
  const notices = Array.isArray(data.notices) ? data.notices : [];
  $("notice-banner").hidden = !notices.length;
  $("notice-banner").replaceChildren(
    ...notices.map((text) => {
      const p = document.createElement("p");
      p.textContent = "📢 " + text;
      return p;
    }),
  );
}
function applyRouteParams() {
  if (routeParamsApplied) return;
  routeParamsApplied = true;
  const { from, to } = readRouteParams(location.search);
  const fromPlace = from && place(from),
    toPlace = to && place(to);
  if (fromPlace) $("start").value = fromPlace.id;
  if (toPlace) {
    $("goal").value = toPlace.id;
    map.setView([toPlace.lat, toPlace.lng], 18);
  }
  syncPickedMarker();
  if (fromPlace && toPlace) renderRoute();
  else if (fromPlace)
    status("Bạn đang ở " + title(fromPlace) + ". Chọn nơi muốn đến rồi bấm Tìm đường.");
  else if (toPlace)
    status("Điểm đến: " + title(toPlace) + ". Bấm “Vị trí của tôi” hoặc chọn điểm bắt đầu, rồi bấm Tìm đường.");
}
function updateNavigation(point, accuracy) {
  if ($("start").value !== "gps" || !currentResult || routeLine.length < 1) {
    $("nav-banner").hidden = true;
    return;
  }
  const progress = progressOnRoute(point, routeLine);
  const remaining = progress.remaining + (endpoint("goal")?.accessDistance || 0);
  const first = $("steps").querySelector(".direction-step");
  $("nav-banner").hidden = false;
  $("nav-banner").classList.toggle("off-route", progress.offRoute > Math.max(30, accuracy));
  if (remaining <= Math.max(15, accuracy / 2)) {
    $("nav-icon").textContent = "⚑";
    $("nav-text").textContent = "Bạn đã đến " + (endpoint("goal")?.name || "nơi");
    $("nav-sub").textContent = "Sai số vị trí khoảng " + Math.round(accuracy) + " m";
    status("Bạn đã đến nơi.");
    return;
  }
  $("nav-icon").textContent = first?.querySelector(".direction-icon")?.textContent || "↑";
  const label = first?.querySelector("strong")?.textContent || "Đi theo tuyến";
  const road = first?.querySelector("small")?.textContent;
  $("nav-text").textContent = label + (road ? " · " + road : "");
  $("nav-sub").textContent =
    progress.offRoute > Math.max(30, accuracy)
      ? "Bạn đang lệch khỏi tuyến, đang tính lại…"
      : "Còn " + fmt(remaining) + " · khoảng " + Math.max(1, Math.ceil(remaining / 80)) + " phút";
  first?.setAttribute("aria-current", "step");
  status("Đang dẫn đường trực tiếp. Còn " + fmt(remaining) + ".");
}
let qrModule = null;
async function renderQr(target, link, filename) {
  qrModule ??= await import("../vendor/qrcode.js");
  const qrcode = qrModule.default ?? qrModule.qrcode;
  const qr = qrcode(0, "M");
  qr.addData(link);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
  $(target).innerHTML = svg;
  const download = $(target + "-download");
  URL.revokeObjectURL(download.href);
  download.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  download.download = filename;
}
async function openShare(p) {
  const base = location.origin + location.pathname;
  const toLink = shareUrl(base, { to: p.id }),
    fromLink = shareUrl(base, { from: p.id });
  $("share-title").textContent = "Chia sẻ " + title(p);
  $("share-link").value = toLink;
  $("native-share").hidden = !navigator.share;
  $("native-share").onclick = () =>
    navigator.share({ title: "VMU Map · " + title(p), text: "Chỉ đường đến " + title(p), url: toLink }).catch(() => {});
  $("copy-share").textContent = "Sao chép";
  $("share-dialog").showModal();
  try {
    const slug = normalize(title(p)).replace(/[^a-z0-9]+/g, "-");
    await renderQr("qr-to", toLink, "qr-den-" + slug + ".svg");
    await renderQr("qr-from", fromLink, "qr-tu-" + slug + ".svg");
  } catch {
    $("qr-to").textContent = $("qr-from").textContent = "Không tạo được mã QR.";
  }
}
$("copy-share").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("share-link").value);
    $("copy-share").textContent = "Đã chép ✓";
  } catch {
    $("share-link").select();
    $("copy-share").textContent = "Nhấn Ctrl+C";
  }
};
$("close-share").onclick = () => $("share-dialog").close();
$("map-expand").onclick = () => {
  const expanded = document.body.classList.toggle("map-expanded");
  $("map-expand").setAttribute("aria-pressed", String(expanded));
  $("map-expand").setAttribute("aria-label", expanded ? "Thu nhỏ bản đồ" : "Phóng to bản đồ");
  map?.invalidateSize({ pan: false });
  if (expanded) $("map").scrollIntoView({ block: "start" });
};
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost"))
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
