import { createDataService, validateDataset } from "./data-service.js";
import { prepareGraph, nearestNode, haversine } from "./routing.js";
import { createLiveSync, subscribeToCampus } from "./live-sync.js";
const $ = (id) => document.getElementById(id);
let service,
  data,
  revision,
  session,
  selected,
  map,
  overlays,
  pin,
  endpointPin,
  dirty = false;
let liveSync;
let formEdited = false, saving = false, editVersion = 0;
let entrance, entranceLayer;
function previewEntrance() {
  entranceLayer?.remove();
  entranceLayer = L.layerGroup().addTo(map);
  const anchor = data.nodes.find(n => n.id === $("place-node").value);
  if (anchor) endpointPin?.setLatLng([anchor.lat, anchor.lng]);
  $("clear-entrance").disabled = !entrance;
  $("entrance-status").textContent = entrance
    ? `Cổng đi bộ: ${entrance.lat.toFixed(6)}, ${entrance.lng.toFixed(6)}`
    : "Chưa đánh dấu cổng đi bộ.";
  if (!entrance || !anchor) return;
  L.polyline([anchor, entrance], { color: "#137450", dashArray: "5 4" }).addTo(entranceLayer);
  L.circleMarker(entrance, { radius: 6, color: "#137450", fillOpacity: 1 })
    .bindTooltip("Cổng đi bộ").addTo(entranceLayer);
}
const notice = (text, error = false) => {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
};
const label = (text) => {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
};
const key = (e) => [e.from, e.to].sort().join(":");
const roads = () => [
  ...new Map((data?.edges || []).map((e) => [key(e), e])).values(),
];
function changed() {
  editVersion++;
  dirty = true;
  $("draft-status").textContent =
    "Có thay đổi trong bản nháp chưa lưu trực tuyến.";
  $("publish").disabled = saving || !session;
}
function updateMapDraft(position) {
  const place = data.places.find(item => item.id === selected);
  if (!place || !session) return;
  const anchor = data.nodes.find(node => node.id === $("place-node").value);
  place.nodeId = anchor.id;
  if (position) {
    place.lat = position.lat;
    place.lng = position.lng;
  }
  place.accessDistance = Math.round(haversine(place, anchor));
  if (entrance) place.entrance = { ...entrance };
  else delete place.entrance;
  previewEntrance();
  changed();
}
function authorized() {
  const allowed = Boolean(session);
  $("editor").disabled = !allowed || !data;
  $("new-place").disabled = !allowed || !data;
  $("import-data").disabled = !allowed;
  $("logout").hidden = !allowed;
  $("login-panel").hidden = allowed;
  $("publish").disabled = saving || !allowed || !dirty || !data;
  $("notices").disabled = !allowed || !data;
  $("export-data").disabled = !data;
}
function fill(place) {
  formEdited = false;
  selected = place.id;
  for (const [id, value] of Object.entries({
    "place-id": place.id,
    "place-name": place.name,
    "place-label": place.mapLabel || "",
    "place-category": place.category,
    "place-lat": place.lat,
    "place-lng": place.lng,
    "place-node": place.nodeId,
    "place-arrival": place.arrivalLabel || "",
    "place-description": place.description || "",
    "place-floors": place.floors ?? "",
    "place-hours": place.hours || "",
    "place-photo": place.photo || "",
  }))
    $(id).value = value;
  pin?.remove();
  endpointPin?.remove();
  pin = L.marker([place.lat, place.lng], { interactive: false })
    .addTo(map)
    .bindTooltip(label(place.name));
  const node = data.nodes.find((n) => n.id === place.nodeId);
  endpointPin = L.circleMarker([node.lat, node.lng], {
    radius: 7,
    color: "#fff",
    weight: 2,
    fillColor: "#e99a00",
    fillOpacity: 1,
  }).addTo(map);
  entrance = place.entrance ?? null;
  $("map-edit-mode").value = "place";
  previewEntrance();
  map.setView([place.lat, place.lng], 18);
  renderPlaces();
}
function renderPlaces() {
  $("place-list").replaceChildren();
  const q = $("place-search").value.toLocaleLowerCase("vi");
  for (const p of (data?.places || []).filter((p) =>
    p.name.toLocaleLowerCase("vi").includes(q),
  )) {
    const b = document.createElement("button");
    b.textContent = p.name;
    b.classList.toggle("active", selected === p.id);
    b.onclick = () => {
      if (!applyPendingForm()) return;
      fill(data.places.find(item => item.id === p.id));
    };
    $("place-list").append(b);
  }
}
function renderRoads() {
  $("road-list").replaceChildren();
  const q = $("road-search").value.toLocaleLowerCase("vi");
  for (const e of roads().filter((e) =>
    (e.name + " " + e.id).toLocaleLowerCase("vi").includes(q),
  )) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = e.name;
    const id = document.createElement("small");
    id.textContent = e.id;
    name.append(id);
    row.append(name);
    for (const text of [
      Math.round(e.distance) + " m",
      e.walkable ? "Mở" : "Đang đóng",
    ]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    const cell = document.createElement("td"),
      button = document.createElement("button");
    button.textContent = e.walkable ? "Đóng đường" : "Mở lại";
    button.disabled = !session;
    button.onclick = () => {
      const next = !e.walkable;
      for (const item of data.edges.filter((item) => key(item) === key(e)))
        item.walkable = next;
      changed();
      render();
    };
    cell.append(button);
    row.append(cell);
    $("road-list").append(row);
  }
}
function render() {
  $("place-count").textContent = data?.places.length || 0;
  $("road-count").textContent = roads().length;
  $("closed-count").textContent = roads().filter((e) => !e.walkable).length;
  renderPlaces();
  renderRoads();
  overlays.clearLayers();
  const nodes = new Map((data?.nodes || []).map((n) => [n.id, n]));
  for (const e of roads()) {
    const a = nodes.get(e.from),
      b = nodes.get(e.to);
    L.polyline(
      [
        [a.lat, a.lng],
        [b.lat, b.lng],
      ],
      { color: e.walkable ? "#00898c" : "#c44343", weight: 3, opacity: 0.65 },
    )
      .addTo(overlays)
      .bindTooltip(label(e.name));
  }
}
async function load(snapshot) {
  const result = snapshot ?? await service.load();
  data = result.data;
  revision = result.revision;
  dirty = false;
  selected = null;
  $("place-node").replaceChildren();
  for (const n of data?.nodes || [])
    $("place-node").add(new Option(n.id, n.id));
  pin?.remove();
  endpointPin?.remove();
  $("place-form").reset();
  $("notices").value = (data?.notices || []).join("\n");
  $("sync-state").textContent = "Đã kết nối";
  $("draft-status").textContent = !data
    ? "Supabase chưa có bản đồ. Đăng nhập, nhập tệp JSON rồi bấm Lưu trực tuyến."
    : "Chưa có thay đổi.";
  authorized();
  render();
  if (data?.places.length) fill(data.places[0]);
}
async function init() {
  try {
    service = await createDataService();
    $("setup-note").hidden = service.configured;
    $("login").disabled = !service.configured;
    map = L.map("admin-map").setView([20.837335, 106.695632], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    overlays = L.layerGroup().addTo(map);
    map.on("click", (e) => {
      if (!session || !data) return;
      if ($("map-edit-mode").value === "entrance") {
        entrance = { lat: e.latlng.lat, lng: e.latlng.lng };
        updateMapDraft();
        return;
      }
      const near = nearestNode(prepareGraph(data), e.latlng);
      if (!near.node) return;
      if ($("map-edit-mode").value === "anchor") {
        $("place-node").value = near.node.id;
        updateMapDraft();
        return;
      }
      $("place-lat").value = e.latlng.lat.toFixed(7);
      $("place-lng").value = e.latlng.lng.toFixed(7);
      if (!entrance) $("place-node").value = near.node.id;
      pin?.setLatLng(e.latlng);
      updateMapDraft(e.latlng);
    });
    await load();
    liveSync = createLiveSync({
      load: (known) => service.loadIfChanged(known),
      subscribe: (change, state) => subscribeToCampus(service, change, state),
      revision,
      onData: async (snapshot) => {
        if (snapshot.revision === revision) return true;
        if (dirty) {
          notice("Dữ liệu trực tuyến vừa thay đổi. Bản nháp của bạn được giữ lại; tải lại dữ liệu trước khi lưu.", true);
          return false;
        }
        await load(snapshot);
        notice("Đã nhận bản đồ mới từ hệ thống trực tiếp.");
        return true;
      },
      onState: (state) => {
        $("sync-state").textContent = state === "live" ? "Cập nhật trực tiếp" : state === "pending" ? "Có bản mới · giữ bản nháp" : state === "error" ? "Mất kết nối · sẽ thử lại" : "Kết nối lại · kiểm tra mỗi 30 giây";
      },
    });
    notice(
      service.configured
        ? "Đăng nhập để cập nhật dữ liệu dùng chung."
        : "Chưa cấu hình Supabase. Xem hướng dẫn triển khai để kết nối.",
    );
  } catch (error) {
    notice(error.message, true);
  }
}
$("login-form").onsubmit = async (e) => {
  e.preventDefault();
  $("login").disabled = true;
  try {
    session = await service.login($("email").value.trim(), $("password").value);
    $("password").value = "";
    await load();
    notice(
      "Đã đăng nhập. Thay đổi được lưu dưới dạng bản nháp trước khi xuất bản.",
    );
  } catch (error) {
    session = null;
    authorized();
    notice(error.message, true);
  } finally {
    $("login").disabled = !service?.configured;
  }
};
$("logout").onclick = async () => {
  try {
    await service.logout(session.access_token);
  } catch {}
  session = null;
  dirty = false;
  authorized();
  await load();
  notice("Đã đăng xuất.");
};
$("place-search").oninput = renderPlaces;
$("road-search").oninput = renderRoads;
$("place-node").onchange = () => updateMapDraft();
$("clear-entrance").onclick = () => {
  entrance = null;
  updateMapDraft();
};
$("new-place").onclick = () => {
  if (!session || !applyPendingForm()) return;
  const n = data.nodes[0],
    p = {
      id: "place-" + crypto.randomUUID(),
      name: "Địa điểm mới",
      category: "Tòa nhà",
      lat: n.lat,
      lng: n.lng,
      nodeId: n.id,
      accessDistance: 0,
    };
  data.places.push(p);
  changed();
  fill(p);
  render();
};
function markFormEdited(event) {
  if (!session || !event.target.matches("input, select, textarea") || event.target.id === "map-edit-mode") return;
  formEdited = true;
  changed();
}
$("place-form").oninput = markFormEdited;
$("place-form").onchange = markFormEdited;
function applyPendingForm() {
  if (!formEdited) return true;
  if (!$("place-form").reportValidity()) return false;
  try {
    const p = data.places.find((p) => p.id === $("place-id").value),
      node = data.nodes.find((n) => n.id === $("place-node").value);
    const next = {
      ...p,
      name: $("place-name").value.trim(),
      mapLabel: $("place-label").value.trim(),
      category: $("place-category").value,
      lat: Number($("place-lat").value),
      lng: Number($("place-lng").value),
      nodeId: node.id,
      arrivalLabel: $("place-arrival").value.trim(),
      description: $("place-description").value.trim(),
      floors: $("place-floors").value === "" ? undefined : Number($("place-floors").value),
      hours: $("place-hours").value.trim(),
      photo: $("place-photo").value.trim(),
      annotationSource: "Thông tin quản trị cập nhật",
    };
    for (const key of ["description", "hours", "photo", "floors"])
      if (next[key] === "" || next[key] === undefined) delete next[key];
    next.accessDistance = Math.round(haversine(next, node));
    if (entrance) next.entrance = { ...entrance };
    else delete next.entrance;
    if (next.nodeId !== p.nodeId || next.arrivalLabel !== (p.arrivalLabel || "")) delete next.arrivalWayId;
    const candidate = {
      ...data,
      places: data.places.map((item) => (item.id === p.id ? next : item)),
    };
    validateDataset(candidate);
    data = candidate;
    formEdited = false;
    pin?.setLatLng([next.lat, next.lng]);
    pin?.setTooltipContent(label(next.name));
    return true;
  } catch (error) {
    notice(error.message, true);
    return false;
  }
}
$("place-form").onsubmit = (e) => {
  e.preventDefault();
  if (!session || !applyPendingForm()) return;
  render();
  notice("Đã cập nhật bản nháp. Bấm Lưu trực tuyến để áp dụng cho mọi người.");
};
$("delete-place").onclick = () => {
  if (!session || !selected) return;
  if (data.places.length === 1) {
    notice("Cần giữ ít nhất một địa điểm trong dữ liệu.", true);
    return;
  }
  if (!confirm("Xóa địa điểm này khỏi bản nháp?")) return;
  data.places = data.places.filter((p) => p.id !== selected);
  selected = null;
  pin?.remove();
  endpointPin?.remove();
  changed();
  render();
  if (data.places.length) fill(data.places[0]);
};
$("publish").onclick = async () => {
  if (!session || !dirty || saving || !applyPendingForm()) return;
  saving = true;
  const version = editVersion;
  $("publish").disabled = true;
  try {
    revision = await service.save(data, revision, session.access_token);
    if (version !== editVersion) {
      notice("Đã lưu thay đổi tại thời điểm bấm. Bạn vừa chỉnh thêm, hãy bấm Lưu trực tuyến lần nữa.");
      return;
    }
    dirty = false;
    renderPlaces();
    $("draft-status").textContent =
      "Đã lưu lúc " + new Date(revision).toLocaleString("vi-VN");
    notice("Đã lưu dữ liệu dùng chung. Các trang bản đồ đang mở sẽ tự nhận cập nhật.");
    void liveSync?.refresh();
  } catch (error) {
    notice(error.message, true);
  } finally {
    saving = false;
    authorized();
  }
};
$("reload-data").onclick = async () => {
  if (dirty && !confirm("Bỏ thay đổi bản nháp và tải lại dữ liệu đã lưu?"))
    return;
  try {
    await load();
    notice("Đã tải lại dữ liệu.");
  } catch (error) {
    notice(error.message, true);
  }
};
$("export-data").onclick = () => {
  if (!data) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "campus.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("import-data").onchange = async (e) => {
  if (!session) return;
  try {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5000000) throw Error("Tệp vượt giới hạn 5 MB.");
    const candidate = validateDataset(JSON.parse(await file.text()));
    data = candidate;
    selected = null;
    $("place-node").replaceChildren();
    for (const n of data.nodes) $("place-node").add(new Option(n.id, n.id));
    changed();
    authorized();
    render();
    if (data.places.length) fill(data.places[0]);
    notice("Đã nhập dữ liệu vào bản nháp, chưa lưu trực tuyến.");
  } catch (error) {
    notice(error.message, true);
  } finally {
    e.target.value = "";
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
window.addEventListener("online", () => liveSync?.refresh());
document.addEventListener("visibilitychange", () => { if (!document.hidden) liveSync?.refresh(); });
window.addEventListener("pagehide", (event) => { if (!event.persisted) liveSync?.stop(); });
init();

$("notices").oninput = () => {
  if (!session || !data) return;
  const notices = $("notices").value
    .split("\n")
    .map((line) => line.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 5);
  data = { ...data };
  if (notices.length) data.notices = notices;
  else delete data.notices;
  changed();
};
