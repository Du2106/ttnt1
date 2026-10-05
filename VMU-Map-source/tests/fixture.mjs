// Small artificial graph for algorithm and API tests; no campus records.
export const data = {
  nodes: [
    { id: "a", lat: 0, lng: 0 },
    { id: "b", lat: 0, lng: 0.0001 },
    { id: "c", lat: 0.0001, lng: 0.0001 },
    { id: "d", lat: 0.0001, lng: 0 },
  ],
  edges: [
    { id: "ab", from: "a", to: "b", distance: 12 },
    { id: "bc", from: "b", to: "c", distance: 12 },
    { id: "ad", from: "a", to: "d", distance: 15 },
    { id: "dc", from: "d", to: "c", distance: 15 },
  ].map((e) => ({ ...e, name: e.id, walkable: true, bidirectional: true })),
  places: [
    {
      id: "p1",
      name: "Start",
      category: "Test",
      lat: 0,
      lng: 0,
      nodeId: "a",
      accessDistance: 0,
    },
    {
      id: "p2",
      name: "Goal",
      category: "Test",
      lat: 0.0001,
      lng: 0.0001,
      nodeId: "c",
      accessDistance: 0,
    },
  ],
  features: [],
  roads: [],
  boundary: [
    [0, 0],
    [0, 0.0001],
    [0.0001, 0.0001],
  ],
};
