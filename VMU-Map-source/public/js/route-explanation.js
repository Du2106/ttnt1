const meters = (value) => value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " m";

export function explainFrame(frame) {
  if (frame.algorithm === "bfs") {
    const choice = `Lấy nút ${frame.nodeId} ở đầu hàng đợi FIFO, độ sâu ${frame.depth} cạnh. `;
    if (frame.noRoute) return choice + "Hàng đợi đã hết; không có tuyến tới đích.";
    if (frame.finished) return choice + "Đã tới đích với số cạnh ít nhất; BFS không tối ưu khoảng cách theo mét.";
    return choice + `Thêm ${frame.relaxations.length} nút chưa được phát hiện vào cuối hàng đợi. Độ dài đến nút này là ${meters(frame.distance)}, không dùng để quyết định thứ tự xét.`;
  }
  const candidates = frame.candidates || [];
  const ties = candidates.filter((item) => Math.abs(item.f - frame.f) < 1e-9);
  const choice = `Chọn nút ${frame.nodeId} vì f = g + h = ${meters(frame.g)} + ${meters(frame.h)} = ${meters(frame.f)}, nhỏ nhất trong ${candidates.length} nút chờ trước bước này.`;
  if (frame.noRoute) return choice + " Đã xét hết các nút có thể tới; không có đường nối tới đích.";
  if (frame.finished) return choice + " Đây là đích, h = 0; lần ngược nút cha để lấy tuyến kết quả.";
  return choice + (ties.length > 1 ? ` Có ${ties.length} nút cùng f nhỏ nhất; giữ thứ tự được đưa vào hàng chờ.` : "") + ` Cập nhật chi phí tốt hơn cho ${frame.relaxations?.length || 0} nút kề.`;
}

export function explainBfsRoute(result, shortest, blockedCount = 0) {
  if (!result.path.length) return ["Không có tuyến nối hai điểm với trạng thái đường hiện tại."];
  return [
    `BFS tìm tuyến ít đoạn nhất: ${result.edges.length} cạnh, tổng chiều dài ${meters(result.totalDistance)}.`,
    "Duyệt theo từng lớp bằng hàng đợi FIFO: lấy nút đầu hàng, thêm nút chưa phát hiện vào cuối hàng. Mỗi nút chỉ được đưa vào hàng một lần.",
    "Khi tới đích, mọi lớp có số cạnh nhỏ hơn đã được xét. BFS tối ưu số cạnh; không sử dụng g, h, f hoặc độ dài đường để ưu tiên nút.",
    `A* tìm tuyến ngắn nhất theo mét trên cùng đồ thị: ${meters(shortest.totalDistance)}. Tuyến BFS dài hơn ${meters(Math.max(0, result.totalDistance - shortest.totalDistance))}.`,
    `Tôn trọng đường một chiều và đường bị đóng; loại ${blockedCount} đoạn tạm đóng trong phiên. Khoảng cách chưa gồm đoạn tiếp cận vào cửa tòa nhà.`,
  ];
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
