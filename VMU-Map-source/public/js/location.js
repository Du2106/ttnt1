import { haversine } from "./routing.js";

// Theo dõi vị trí liên tục với GPS độ chính xác cao, lọc nhiễu và làm mượt.
// Trình duyệt tự kết hợp GPS, Wi-Fi và trạm phát sóng; trong nhà sai số
// thường vẫn 10–50 m, nên bản đồ luôn hiển thị vòng sai số kèm theo.

export const WATCH_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 20000,
});

// Bộ lọc Kalman đơn giản cho vị trí người đi bộ.
// - Mỗi lần đo được tin theo tỉ lệ nghịch với bình phương sai số.
// - Bỏ các lần đo kém hơn hẳn ước lượng hiện tại hoặc nhảy xa phi lý.
// - Nếu 3 lần nhảy xa liên tiếp, coi như người dùng thật sự đã đổi chỗ và bắt đầu lại.
export function createPositionFilter({
  maxSpeed = 7,
  walkSpeed = 1.5,
  poorAccuracy = 60,
  maxRejections = 3,
} = {}) {
  let estimate = null,
    rejections = 0;
  const start = (fix) => {
    rejections = 0;
    estimate = { lat: fix.lat, lng: fix.lng, variance: fix.accuracy ** 2, time: fix.time };
    return result();
  };
  const result = () => ({
    lat: estimate.lat,
    lng: estimate.lng,
    accuracy: Math.max(Math.sqrt(estimate.variance), 3),
    time: estimate.time,
  });
  return {
    update(fix) {
      if (
        !Number.isFinite(fix.lat) ||
        !Number.isFinite(fix.lng) ||
        Math.abs(fix.lat) > 90 ||
        Math.abs(fix.lng) > 180 ||
        !Number.isFinite(fix.accuracy) ||
        fix.accuracy < 0
      )
        return null;
      if (!estimate) return start(fix);
      const sigma = Math.sqrt(estimate.variance);
      const dt = Math.max((fix.time - estimate.time) / 1000, 0);
      const poor = fix.accuracy > poorAccuracy && fix.accuracy > sigma * 2;
      const jump =
        haversine(estimate, fix) > maxSpeed * Math.max(dt, 1) + fix.accuracy + sigma;
      // Điểm kém chỉ bị bỏ qua; sai số ước lượng tăng dần theo thời gian
      // nên điểm kém sẽ lại được nhận nếu lâu không có điểm tốt hơn.
      if (poor) return null;
      if (jump) {
        if (++rejections >= maxRejections) return start(fix);
        return null;
      }
      rejections = 0;
      const predicted = estimate.variance + walkSpeed ** 2 * dt;
      const gain = predicted / (predicted + fix.accuracy ** 2);
      estimate = {
        lat: estimate.lat + gain * (fix.lat - estimate.lat),
        lng: estimate.lng + gain * (fix.lng - estimate.lng),
        variance: (1 - gain) * predicted,
        time: Math.max(fix.time, estimate.time),
      };
      return result();
    },
    reset() {
      estimate = null;
      rejections = 0;
    },
  };
}

export function watchDevicePosition({
  geolocation,
  secureContext = true,
  onUpdate,
  onError,
  filter = createPositionFilter(),
  now = () => Date.now(),
}) {
  if (!secureContext) {
    onError({ code: 4, message: "Insecure context" });
    return () => {};
  }
  if (!geolocation) {
    onError({ code: 5, message: "Geolocation unsupported" });
    return () => {};
  }
  let id;
  try {
    id = geolocation.watchPosition(
      (position) => {
        const c = position.coords;
        const estimate = filter.update({
          lat: c.latitude,
          lng: c.longitude,
          accuracy: c.accuracy,
          time: position.timestamp || now(),
        });
        if (estimate) onUpdate(estimate);
      },
      onError,
      WATCH_OPTIONS,
    );
  } catch (error) {
    onError(error);
    return () => {};
  }
  return () => geolocation.clearWatch(id);
}

// Quy tắc chẵn–lẻ trên mọi vòng của đa giác: hỗ trợ lỗ và đa giác nhiều phần.
export function pointInPolygon(point, points) {
  const rings = [];
  const collect = (value) => {
    if (!Array.isArray(value) || !value.length) return;
    if (typeof value[0][0] === "number") rings.push(value);
    else value.forEach(collect);
  };
  if (Array.isArray(points) && typeof points[0] === "number") return false;
  collect(points);
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [aLat, aLng] = ring[i],
        [bLat, bLng] = ring[j];
      if (
        aLat > point.lat !== bLat > point.lat &&
        point.lng < ((bLng - aLng) * (point.lat - aLat)) / (bLat - aLat) + aLng
      )
        inside = !inside;
    }
  return inside;
}

// Địa điểm (tòa nhà) có hình khối chứa điểm, nếu có.
export function placeAt(data, point) {
  for (const feature of data.features) {
    const place = data.places.find((p) => String(p.id) === String(feature.id));
    if (place && pointInPolygon(point, feature.points)) return place;
  }
  return null;
}

export function locationErrorMessage(error) {
  switch (error.code) {
    case 1:
      return "Quyền vị trí bị từ chối hoặc bị chặn. Hãy cho phép Vị trí trong cài đặt của trang, rồi thử lại.";
    case 2:
      return "Trình duyệt không cung cấp được vị trí. Kiểm tra dịch vụ Vị trí của Windows và kết nối mạng; thử mở trang bằng Chrome hoặc Edge.";
    case 3:
      return "Hết thời gian chờ tín hiệu vị trí. Kiểm tra kết nối mạng và dịch vụ Vị trí, rồi bấm thử lại.";
    case 4:
      return "Lấy vị trí cần HTTPS hoặc địa chỉ local đáng tin cậy. Với bản local, mở http://127.0.0.1:5173 trên máy chạy ứng dụng.";
    case 5:
      return "Trình duyệt này không hỗ trợ lấy vị trí. Hãy mở trang bằng Chrome hoặc Edge.";
    default:
      return "Không lấy được vị trí do lỗi trình duyệt. Hãy thử lại bằng Chrome hoặc Edge; bạn vẫn có thể chọn điểm đầu thủ công.";
  }
}
