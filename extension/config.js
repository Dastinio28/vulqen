// Local ports where the Vulqen app may listen, tried in this order.
// The first one whose GET /ext/state answers { v: 1, app: "Vulqen" } wins.
export const PORTS = [47821, 47822, 47823, 47824, 47825, 47826, 47827, 47828, 47829, 47830];
