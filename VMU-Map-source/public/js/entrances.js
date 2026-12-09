import { haversine } from "./routing.js";

export function withEntrances(data) {
  const nodes = [...data.nodes];
  const edges = [...data.edges];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const edgeIds = new Set(edges.map(edge => edge.id));
  const places = data.places.map(place => {
    if (!place.entrance) return place;
    const anchor = byId.get(place.nodeId);
    const distance = haversine(anchor, place.entrance);
    let nodeId = anchor.id;
    if (distance > 0) {
      nodeId = "entrance-" + place.id;
      while (byId.has(nodeId) || edgeIds.has(nodeId)) nodeId += "-";
      const node = { ...place.entrance, id: nodeId };
      nodes.push(node);
      byId.set(nodeId, node);
      edgeIds.add(nodeId);
      edges.push({ id: nodeId, from: anchor.id, to: nodeId, distance,
        bidirectional: true, walkable: true, name: "Lối vào " + place.name });
    }
    return { ...place, nodeId, accessDistance: 0, arrivalLabel: "Cổng " + place.name };
  });
  return { ...data, nodes, edges, places };
}
