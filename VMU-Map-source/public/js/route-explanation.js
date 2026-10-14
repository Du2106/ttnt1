const meters = (value) => value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " m";

export function explainFrame(frame) {
  const candidates = frame.candidates || [];
  const ties = candidates.filter((item) => Math.abs(item.f - frame.f) < 1e-9);
  const choice = `Chọn nút ${frame.nodeId} vì f = g + h = ${meters(frame.g)} + ${meters(frame.h)} = ${meters(frame.f)}, nhỏ nhất trong ${candidates.length} nút chờ trước bước này.`;
  if (frame.noRoute) return choice + " Đã xét hết các nút có thể tới; không có đường nối tới đích.";
  if (frame.finished) return choice + " Đây là đích, h = 0; lần ngược nút cha để lấy tuyến kết quả.";
  return choice + (ties.length > 1 ? ` Có ${ties.length} nút cùng f nhỏ nhất; giữ thứ tự được đưa vào hàng chờ.` : "") + ` Cập nhật chi phí tốt hơn cho ${frame.relaxations?.length || 0} nút kề.`;
}

export function explainRoute(astar, dijkstra, blockedCount = 0) {
  if (!astar.path.length) return ["Không có tuyến nối hai điểm với trạng thái đường hiện tại."];
  const same = dijkstra.path.length > 0 && Math.abs(astar.totalDistance - dijkstra.totalDistance) < 1e-6;
  return [
    `Tổng ${astar.edges.length} đoạn đường: ${meters(astar.totalDistance)}. Đây là tổng trọng số cạnh, không phải khoảng cách đường chim bay.`,
    "Mỗi bước A* chọn nút có f = g + h nhỏ nhất trong hàng chờ. g là quãng đường tốt nhất đã tìm được từ điểm đầu; h là ước lượng còn lại đến đích, không phải đoạn đường đã đi.",
    "h dùng khoảng cách Haversine với hệ số không vượt trọng số cạnh. Khi đích được lấy ra khỏi hàng chờ, h = 0 và không còn nhánh nào có cận dưới nhỏ hơn chi phí tuyến đã tìm.",
    same ? `Đối chiếu Dijkstra trên cùng đồ thị: ${meters(dijkstra.totalDistance)}, chênh lệch ${meters(Math.abs(astar.totalDistance - dijkstra.totalDistance))}. Kết quả khớp; có thể có nhiều tuyến cùng độ dài.` : "Kết quả A* chưa khớp Dijkstra. Cần kiểm tra dữ liệu và thuật toán trước khi kết luận tuyến ngắn nhất.",
    `Chỉ xét đường đang mở và đúng chiều; ${blockedCount} đoạn tạm đóng trong phiên bị loại. Kết luận áp dụng cho đồ thị hiện tại, chưa cộng đoạn tiếp cận từ nút đường tới cửa tòa nhà.`,
  ];
}
