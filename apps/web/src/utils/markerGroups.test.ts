import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertCloseTo } from '../test/assertions.ts';
import { groupOverlapping, spreadAround, worldPixel } from './markerGroups.ts';

const TOKYO = { latitude: 35.6812, longitude: 139.7671 };

const at = (id: number, latitude: number, longitude: number) => ({
  id,
  latitude,
  longitude
});

const ids = (groups: { id: number }[][]) =>
  groups.map((group) => group.map((item) => item.id));

describe('worldPixel', () => {
  it('places the origin at the center of the world', () => {
    const point = worldPixel({ latitude: 0, longitude: 0 }, 0);

    assert.deepEqual(point, { x: 128, y: 128 });
  });

  it('doubles the coordinates with each zoom level', () => {
    const low = worldPixel(TOKYO, 10);
    const high = worldPixel(TOKYO, 11);

    assertCloseTo(high.x, low.x * 2, 1e-6);
    assertCloseTo(high.y, low.y * 2, 1e-6);
  });

  it('stays finite at the poles', () => {
    const point = worldPixel({ latitude: 90, longitude: 0 }, 0);

    assert.ok(Number.isFinite(point.y));
  });
});

describe('groupOverlapping', () => {
  it('groups items at the same position', () => {
    const items = [at(1, 35.68, 139.76), at(2, 35.68, 139.76)];

    assert.deepEqual(ids(groupOverlapping(items, { zoom: 22, radius: 40 })), [
      [1, 2]
    ]);
  });

  it('keeps items apart once they no longer overlap on screen', () => {
    const items = [at(1, 35.68, 139.76), at(2, 35.68, 139.76005)];

    assert.deepEqual(ids(groupOverlapping(items, { zoom: 22, radius: 40 })), [
      [1],
      [2]
    ]);
    assert.deepEqual(ids(groupOverlapping(items, { zoom: 15, radius: 40 })), [
      [1, 2]
    ]);
  });

  it('measures from the first item of a group, so overlaps do not chain', () => {
    const step = 0.00003;
    const items = [
      at(1, 0, 0),
      at(2, 0, step),
      at(3, 0, step * 2),
      at(4, 0, step * 3)
    ];
    const zoom = 22;
    const radius =
      (worldPixel(items[1], zoom).x - worldPixel(items[0], zoom).x) * 1.5;

    assert.deepEqual(ids(groupOverlapping(items, { zoom, radius })), [
      [1, 2],
      [3, 4]
    ]);
  });

  it('joins the nearest group when an item overlaps several', () => {
    const items = [at(1, 0, 0), at(2, 0, 0.0001), at(3, 0, 0.00007)];
    const zoom = 22;
    const radius =
      (worldPixel(items[1], zoom).x - worldPixel(items[0], zoom).x) * 0.9;

    assert.deepEqual(ids(groupOverlapping(items, { zoom, radius })), [
      [1],
      [2, 3]
    ]);
  });

  it('groups items across the antimeridian', () => {
    const items = [at(1, 0, 179.999995), at(2, 0, -179.999995)];

    assert.deepEqual(ids(groupOverlapping(items, { zoom: 22, radius: 40 })), [
      [1, 2]
    ]);
  });

  it('keeps the order of the items within and across groups', () => {
    const items = [
      at(3, 35.68, 139.76),
      at(1, 34.7, 135.49),
      at(2, 35.68, 139.76)
    ];

    assert.deepEqual(ids(groupOverlapping(items, { zoom: 22, radius: 40 })), [
      [3, 2],
      [1]
    ]);
  });

  it('returns no groups for no items', () => {
    assert.deepEqual(groupOverlapping([], { zoom: 22, radius: 40 }), []);
  });
});

describe('spreadAround', () => {
  const SPACING = 48;

  const gaps = (count: number) => {
    const offsets = spreadAround(count, SPACING);
    const distances: number[] = [];

    for (const [index, a] of offsets.entries()) {
      distances.push(Math.hypot(a.x, a.y));

      for (const b of offsets.slice(index + 1)) {
        distances.push(Math.hypot(a.x - b.x, a.y - b.y));
      }
    }

    return { offsets, closest: Math.min(...distances) };
  };

  it('returns one offset per marker', () => {
    for (const count of [0, 1, 2, 8, 9, 30]) {
      assert.equal(spreadAround(count, SPACING).length, count);
    }
  });

  it('keeps the markers and the shared point apart on the circle', () => {
    for (const count of [2, 3, 5, 8]) {
      assert.ok(gaps(count).closest >= SPACING - 1e-6, `count ${count}`);
    }
  });

  it('keeps the markers and the shared point apart on the spiral', () => {
    for (const count of [9, 20, 50]) {
      assert.ok(gaps(count).closest >= SPACING * 0.9, `count ${count}`);
    }
  });

  it('places no marker of a circle straight below the shared point', () => {
    for (let count = 2; count <= 8; count += 1) {
      assert.ok(
        spreadAround(count, SPACING).every(
          ({ x, y }) => y <= 0 || Math.abs(x) >= SPACING / 2 - 1e-6
        ),
        `count ${count}`
      );
    }
  });

  it('leaves a lone marker in place', () => {
    assert.deepEqual(spreadAround(1, SPACING), [{ x: 0, y: 0 }]);
  });

  it('places two markers side by side', () => {
    const [left, right] = spreadAround(2, SPACING);

    assertCloseTo(left.x, -SPACING, 1e-6);
    assertCloseTo(left.y, 0, 1e-6);
    assertCloseTo(right.x, SPACING, 1e-6);
    assertCloseTo(right.y, 0, 1e-6);
  });
});
