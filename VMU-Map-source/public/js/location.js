function positionRequest(geolocation, options) {
  return new Promise((resolve, reject) => {
    try {
      geolocation.getCurrentPosition(resolve, reject, options);
    } catch (error) {
      reject(error);
    }
  });
}
export async function getDevicePosition({
  geolocation,
  secureContext = true,
  onRetry = () => {},
}) {
  if (!secureContext) throw { code: 4, message: "Insecure context" };
  if (!geolocation) throw { code: 5, message: "Geolocation unsupported" };
  let approximate;
  try {
    approximate = await positionRequest(geolocation, {
      enableHighAccuracy: false,
      timeout: 15000,
      maximumAge: 0,
    });
    if (approximate.coords.accuracy <= 100) return approximate;
  } catch (error) {
    if (error.code === 1) throw error;
    if (error.code !== 2 && error.code !== 3) throw error;
  }
  onRetry();
  try {
    return await positionRequest(geolocation, {
      enableHighAccuracy: true,
      timeout: 25000,
      maximumAge: 0,
    });
  } catch (error) {
    if (error.code !== 1 && approximate) return approximate;
    throw error;
  }
}
export function locationErrorMessage(error) {
  switch (error.code) {
    case 1:
      return "Quyền vị trí bị từ chối hoặc bị chặn. Hãy cho phép Vị trí trong cài đặt của trang, rồi thử lại.";
    case 2:
      return "Trình duyệt không cung cấp được vị trí. Kiểm tra dịch vụ Vị trí của Windows và kết nối mạng; thử mở trang bằng Chrome hoặc Edge.";
    case 3:
      return "Hết thời gian chờ lấy vị trí sau hai lần thử. Kiểm tra kết nối mạng và dịch vụ Vị trí, rồi bấm thử lại.";
    case 4:
      return "Lấy vị trí cần HTTPS hoặc địa chỉ local đáng tin cậy. Với bản local, mở http://127.0.0.1:5173 trên máy chạy ứng dụng.";
    case 5:
      return "Trình duyệt này không hỗ trợ lấy vị trí. Hãy mở trang bằng Chrome hoặc Edge.";
    default:
      return "Không lấy được vị trí do lỗi trình duyệt. Hãy thử lại bằng Chrome hoặc Edge; bạn vẫn có thể chọn điểm đầu thủ công.";
  }
}
