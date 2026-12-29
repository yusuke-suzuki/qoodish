type Position = {
  latitude: number;
  longitude: number;
};

type Point = {
  x: number;
  y: number;
};

type Options = {
  zoom: number;
  radius: number;
};

const TILE_SIZE = 256;
const MAX_SIN_LATITUDE = 0.9999;

export function worldPixel(
  { latitude, longitude }: Position,
  zoom: number
): Point {
  const scale = TILE_SIZE * 2 ** zoom;
  const sin = Math.min(
    Math.max(Math.sin((latitude * Math.PI) / 180), -MAX_SIN_LATITUDE),
    MAX_SIN_LATITUDE
  );

  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
  };
}

export function groupOverlapping<T extends Position>(
  items: T[],
  { zoom, radius }: Options
): T[][] {
  const worldWidth = TILE_SIZE * 2 ** zoom;
  const columns = Math.ceil(worldWidth / radius);
  const seedsByCell = new Map<string, { seed: Point; members: T[] }[]>();
  const groups: T[][] = [];

  const cellKey = (column: number, row: number) =>
    `${((column % columns) + columns) % columns},${row}`;

  const distance = (a: Point, b: Point) => {
    const dx = Math.abs(a.x - b.x);

    return Math.hypot(Math.min(dx, worldWidth - dx), a.y - b.y);
  };

  for (const item of items) {
    const point = worldPixel(item, zoom);
    const column = Math.floor(point.x / radius);
    const row = Math.floor(point.y / radius);

    let nearest: { seed: Point; members: T[] } | null = null;
    let nearestDistance = radius;

    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const group of seedsByCell.get(cellKey(column + dx, row + dy)) ??
          []) {
          const groupDistance = distance(point, group.seed);

          if (groupDistance < nearestDistance) {
            nearest = group;
            nearestDistance = groupDistance;
          }
        }
      }
    }

    if (nearest) {
      nearest.members.push(item);
      continue;
    }

    const group = { seed: point, members: [item] };
    const key = cellKey(column, row);

    seedsByCell.set(key, [...(seedsByCell.get(key) ?? []), group]);
    groups.push(group.members);
  }

  return groups;
}

const CIRCLE_CAPACITY = 8;

// Offsets in screen pixels at which to spread the given number of markers
// around the point they share: on a circle while it fits them, and on a
// spiral beyond that, as OverlappingMarkerSpiderfier and Leaflet.markercluster
// do. Neighboring offsets are at least `spacing` apart, as is each offset from
// the shared point, so the legs drawn to it stay visible.
export function spreadAround(count: number, spacing: number): Point[] {
  if (count < 2) {
    // A lone marker has nothing to make room for.
    return Array.from({ length: count }, () => ({ x: 0, y: 0 }));
  }

  if (count <= CIRCLE_CAPACITY) {
    const radius = Math.max(spacing, spacing / (2 * Math.sin(Math.PI / count)));
    // Start so that the markers sit symmetrically about the vertical axis, with
    // none straight below the point, where it would cover its own leg.
    const start = -Math.PI / 2 - (count % 2 === 0 ? Math.PI / count : 0);

    return Array.from({ length: count }, (_, index) => {
      const angle = start + (2 * Math.PI * index) / count;

      return {
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle)
      };
    });
  }

  const offsets: Point[] = [];
  let angle = 0;

  for (let index = 0; index < count; index += 1) {
    // An Archimedean spiral whose turns are `spacing` apart.
    const radius = spacing + (spacing * angle) / (2 * Math.PI);

    offsets.push({
      x: radius * Math.cos(angle - Math.PI / 2),
      y: radius * Math.sin(angle - Math.PI / 2)
    });
    angle += spacing / radius;
  }

  return offsets;
}
