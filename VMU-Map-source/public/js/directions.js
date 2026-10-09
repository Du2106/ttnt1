const radians = (degrees) => (degrees * Math.PI) / 180;

export function bearing(a, b) {
  const lat1 = radians(a.lat),
    lat2 = radians(b.lat);
  const delta = radians(b.lng - a.lng);
  return (
    ((Math.atan2(
      Math.sin(delta) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) * Math.cos(delta),
    ) *
      180) /
      Math.PI +
      360) %
    360
  );
}

export function turnType(before, after) {
  const angle = ((after - before + 540) % 360) - 180;
  if (Math.abs(angle) >= 155) return "uturn";
  if (angle >= 40) return "right";
  if (angle <= -40) return "left";
  return "straight";
}

export const directionLabels = {
  start: "Bắt đầu đi bộ",
  straight: "Đi tiếp",
  left: "Rẽ trái",
  right: "Rẽ phải",
  uturn: "Quay lại",
  arrival: "Đến điểm cuối tuyến",
};

export function buildDirections(graph, result) {
  if (!result.path.length) return [];
  const segments = [];
  let previousBearing;
  for (let i = 0; i < result.edges.length; i++) {
    const from = graph.nodes.get(result.path[i]);
    const to = graph.nodes.get(result.path[i + 1]);
    const edge = result.edges[i];
    const heading =
      from.lat === to.lat && from.lng === to.lng
        ? (previousBearing ?? 0)
        : bearing(from, to);
    const turn =
      previousBearing === undefined
        ? "start"
        : turnType(previousBearing, heading);
    const name = edge.name?.trim() || "Đường trong khuôn viên";
    const last = segments.at(-1);
    if (last && last.name === name && turn === "straight") {
      last.distance += edge.distance;
      last.points.push([to.lat, to.lng]);
    } else {
      segments.push({
        turn,
        name,
        distance: edge.distance,
        points: [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
      });
    }
    previousBearing = heading;
  }
  const end = graph.nodes.get(result.path.at(-1));
  segments.push({
    turn: "arrival",
    name: "",
    distance: 0,
    points: [[end.lat, end.lng]],
  });
  return segments;
}
