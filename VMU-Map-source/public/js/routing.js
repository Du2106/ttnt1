export function haversine(a, b) {
  const r = Math.PI / 180,
    dlat = (b.lat - a.lat) * r,
    dlon = (b.lng - a.lng) * r;
  return (
    6371000 *
    2 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(dlat / 2) ** 2 +
            Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dlon / 2) ** 2,
        ),
      ),
    )
  );
}
export function prepareGraph(data, blockedEdges = new Set()) {
  const nodes = new Map(data.nodes.map((n) => [n.id, n])),
    adj = new Map(data.nodes.map((n) => [n.id, []]));
  let heuristicScale = 1;
  for (const e of data.edges) {
    if (
      !nodes.has(e.from) ||
      !nodes.has(e.to) ||
      !(e.distance > 0) ||
      !Number.isFinite(e.distance)
    )
      throw Error("Dữ liệu cạnh không hợp lệ");
    if (e.distance + 0.01 < haversine(nodes.get(e.from), nodes.get(e.to)))
      throw Error("Trọng số nhỏ hơn khoảng cách đường thẳng");
    if (!e.walkable || blockedEdges.has(e.id)) continue;
    const direct = haversine(nodes.get(e.from), nodes.get(e.to));
    if (direct > 0) heuristicScale = Math.min(heuristicScale, e.distance / direct);
    adj.get(e.from).push({ to: e.to, cost: e.distance, edge: e });
    if (e.bidirectional)
      adj.get(e.to).push({ to: e.from, cost: e.distance, edge: e });
  }
  return { nodes, adj, heuristicScale };
}
export function findRoute(
  graph,
  start,
  goal,
  algorithm = "astar",
  options = {},
) {
  if (algorithm === "bfs") return findBreadthFirstRoute(graph, start, goal, options);
  const began = performance.now();
  if (!graph.nodes.has(start) || !graph.nodes.has(goal))
    throw Error("Điểm đầu hoặc điểm đến không hợp lệ");
  const open = new Set([start]),
    g = new Map([[start, 0]]),
    previous = new Map(),
    trace = [],
    steps = [],
    closed = new Set();
  const h = (id) =>
    algorithm === "dijkstra"
      ? 0
      : (graph.heuristicScale ?? 1) * haversine(graph.nodes.get(id), graph.nodes.get(goal));
  function recordStep(current, candidates, relaxations, finished = false) {
    if (!options.captureSteps) return;
    const path = [current];
    while (previous.has(path[0])) path.unshift(previous.get(path[0]).from);
    steps.push({
      nodeId: current,
      g: g.get(current),
      h: h(current),
      f: g.get(current) + h(current),
      open: [...open]
        .map((nodeId) => ({
          nodeId,
          g: g.get(nodeId),
          h: h(nodeId),
          f: g.get(nodeId) + h(nodeId),
        }))
        .sort((a, b) => a.f - b.f),
      closed: [...closed],
      path,
      finished,
      candidates,
      relaxations,
    });
  }
  while (open.size) {
    const candidates = options.captureSteps
      ? [...open].map((nodeId) => ({ nodeId, g: g.get(nodeId), h: h(nodeId), f: g.get(nodeId) + h(nodeId) })).sort((a, b) => a.f - b.f)
      : [];
    const relaxations = [];
    let current = null,
      best = Infinity;
    for (const id of open) {
      const f = g.get(id) + h(id);
      if (f < best) {
        best = f;
        current = id;
      }
    }
    open.delete(current);
    closed.add(current);
    trace.push({ nodeId: current, g: g.get(current), h: h(current), f: best });
    if (current === goal) {
      recordStep(current, candidates, relaxations, true);
      const path = [goal],
        edges = [];
      while (path[0] !== start) {
        const step = previous.get(path[0]);
        edges.unshift(step.edge);
        path.unshift(step.from);
      }
      return {
        path,
        edges,
        totalDistance: g.get(goal),
        expandedNodes: trace.length,
        executionTimeMs: performance.now() - began,
        trace,
        steps,
      };
    }
    for (const next of graph.adj.get(current)) {
      const cost = g.get(current) + next.cost;
      if (cost < (g.get(next.to) ?? Infinity)) {
        if (options.captureSteps) relaxations.push({ nodeId: next.to, previousG: g.get(next.to) ?? null, g: cost, edgeId: next.edge.id });
        g.set(next.to, cost);
        previous.set(next.to, { from: current, edge: next.edge });
        open.add(next.to);
        closed.delete(next.to);
      }
    }
    recordStep(current, candidates, relaxations);
  }
  if (steps.length) {
    steps.at(-1).finished = true;
    steps.at(-1).noRoute = true;
  }
  return {
    path: [],
    edges: [],
    totalDistance: 0,
    expandedNodes: trace.length,
    executionTimeMs: performance.now() - began,
    trace,
    steps,
  };
}
export function findBreadthFirstRoute(graph, start, goal, options = {}) {
  const began = performance.now();
  if (!graph.nodes.has(start) || !graph.nodes.has(goal))
    throw Error("Điểm đầu hoặc điểm đến không hợp lệ");
  const queue = [start], discovered = new Set([start]), closed = [];
  const parents = new Map(), depth = new Map([[start, 0]]), distance = new Map([[start, 0]]);
  const trace = [], steps = [];
  let head = 0;
  const score = (nodeId) => ({ nodeId, depth: depth.get(nodeId), distance: distance.get(nodeId) });
  function pathTo(id) {
    const path = [id], edges = [];
    while (parents.has(path[0])) {
      const parent = parents.get(path[0]);
      path.unshift(parent.from);
      edges.unshift(parent.edge);
    }
    return { path, edges };
  }
  while (head < queue.length) {
    const candidates = options.captureSteps ? queue.slice(head).map(score) : [];
    const current = queue[head++], relaxations = [];
    closed.push(current);
    trace.push(score(current));
    if (current !== goal) {
      for (const next of graph.adj.get(current)) {
        if (discovered.has(next.to)) continue;
        discovered.add(next.to);
        parents.set(next.to, { from: current, edge: next.edge });
        depth.set(next.to, depth.get(current) + 1);
        distance.set(next.to, distance.get(current) + next.cost);
        queue.push(next.to);
        if (options.captureSteps) relaxations.push({ nodeId: next.to, edgeId: next.edge.id });
      }
    }
    const reached = current === goal;
    if (options.captureSteps) steps.push({
      ...score(current), algorithm: "bfs", candidates, relaxations,
      open: queue.slice(head).map(score), closed: [...closed],
      path: pathTo(current).path, finished: reached,
    });
    if (reached) return {
      ...pathTo(goal), totalDistance: distance.get(goal),
      expandedNodes: trace.length, executionTimeMs: performance.now() - began, trace, steps,
    };
  }
  if (steps.length) Object.assign(steps.at(-1), { finished: true, noRoute: true });
  return { path: [], edges: [], totalDistance: 0, expandedNodes: trace.length,
    executionTimeMs: performance.now() - began, trace, steps };
}
export function nearestNode(graph, point) {
  let result = null,
    distance = Infinity;
  for (const n of graph.nodes.values()) {
    if (!graph.adj.get(n.id).length) continue;
    const d = haversine(point, n);
    if (d < distance) {
      distance = d;
      result = n;
    }
  }
  return { node: result, distance };
}
