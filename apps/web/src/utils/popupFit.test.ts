import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { panIntoView, panToFit, whenLaidOut } from './popupFit.ts';

const view = { top: 0, right: 800, bottom: 600, left: 0 };

describe('panToFit', () => {
  it('leaves a popup inside the margin where it is', () => {
    assert.deepEqual(
      panToFit({ top: 100, right: 500, bottom: 400, left: 200 }, view, 16),
      { x: 0, y: 0 }
    );
  });

  it('pans up by how far the popup sticks out above the margin', () => {
    assert.deepEqual(
      panToFit({ top: -50, right: 500, bottom: 250, left: 200 }, view, 16),
      { x: 0, y: -66 }
    );
  });

  it('pans down by how far the popup sticks out below the margin', () => {
    assert.deepEqual(
      panToFit({ top: 400, right: 500, bottom: 700, left: 200 }, view, 16),
      { x: 0, y: 116 }
    );
  });

  it('pans along both axes for a popup past a corner', () => {
    assert.deepEqual(
      panToFit({ top: -10, right: 900, bottom: 290, left: 580 }, view, 16),
      { x: 116, y: -26 }
    );
  });

  it('keeps the top of a popup taller than the view in sight', () => {
    assert.deepEqual(
      panToFit({ top: 100, right: 500, bottom: 900, left: 200 }, view, 16),
      { x: 0, y: 84 }
    );
  });

  const searchBox = { top: 0, right: 400, bottom: 90, left: 0 };

  it('keeps a popup below a control at the top it would sit under', () => {
    assert.deepEqual(
      panToFit({ top: 16, right: 500, bottom: 316, left: 200 }, view, 16, [
        searchBox
      ]),
      { x: 0, y: -90 }
    );
  });

  it('keeps a popup above a control at the bottom it would sit over', () => {
    assert.deepEqual(
      panToFit({ top: 240, right: 500, bottom: 540, left: 200 }, view, 16, [
        { top: 520, right: 800, bottom: 600, left: 400 }
      ]),
      { x: 0, y: 36 }
    );
  });

  it('ignores a control beside the popup', () => {
    assert.deepEqual(
      panToFit({ top: 16, right: 760, bottom: 316, left: 460 }, view, 16, [
        searchBox
      ]),
      { x: 0, y: 0 }
    );
  });

  it('checks the control against where the popup is panned to', () => {
    assert.deepEqual(
      panToFit({ top: 16, right: 1000, bottom: 316, left: 700 }, view, 16, [
        { top: 0, right: 600, bottom: 90, left: 400 }
      ]),
      { x: 216, y: -90 }
    );
  });

  it('reads a view whose sides are getters, as a DOMRect has', () => {
    class Rect {
      get top() {
        return 0;
      }
      get right() {
        return 800;
      }
      get bottom() {
        return 600;
      }
      get left() {
        return 0;
      }
    }

    assert.deepEqual(
      panToFit(
        { top: 16, right: 500, bottom: 316, left: 200 },
        new Rect(),
        16,
        [searchBox]
      ),
      { x: 0, y: -90 }
    );
  });

  it('ignores a control that is not laid out', () => {
    assert.deepEqual(
      panToFit({ top: 16, right: 500, bottom: 316, left: 200 }, view, 16, [
        { top: 0, right: 0, bottom: 0, left: 0 }
      ]),
      { x: 0, y: 0 }
    );
  });
});

const boxOf = (box: {
  top: number;
  right: number;
  bottom: number;
  left: number;
}) => ({
  getBoundingClientRect: () =>
    ({ ...box, height: box.bottom - box.top }) as DOMRect
});

describe('panIntoView', () => {
  it('pans the map by how far the popup sticks out', () => {
    const pans: [number, number][] = [];
    const map = {
      getDiv: () => boxOf(view),
      panBy: (x: number, y: number) => pans.push([x, y])
    };

    panIntoView(
      map,
      boxOf({ top: -50, right: 500, bottom: 250, left: 200 }),
      16
    );

    assert.deepEqual(pans, [[0, -66]]);
  });

  it('leaves the map alone when the popup already fits', () => {
    const pans: [number, number][] = [];
    const map = {
      getDiv: () => boxOf(view),
      panBy: (x: number, y: number) => pans.push([x, y])
    };

    panIntoView(
      map,
      boxOf({ top: 100, right: 500, bottom: 400, left: 200 }),
      16
    );

    assert.deepEqual(pans, []);
  });
});

describe('whenLaidOut', () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;

  const runFrames = (count: number) => {
    for (let i = 0; i < count; i++) {
      const pending = [...frames.entries()];
      frames.clear();

      for (const [, callback] of pending) {
        callback(0);
      }
    }
  };

  beforeEach(() => {
    frames = new Map();
    nextFrame = 0;
    globalThis.requestAnimationFrame = (callback) => {
      nextFrame += 1;
      frames.set(nextFrame, callback);
      return nextFrame;
    };
    globalThis.cancelAnimationFrame = (id) => {
      frames.delete(id);
    };
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  });

  const elementWithHeight = (heights: number[]) => {
    let call = 0;

    return {
      getBoundingClientRect: () =>
        ({ height: heights[Math.min(call++, heights.length - 1)] }) as DOMRect
    };
  };

  it('calls back once the element has a height', () => {
    let calls = 0;
    whenLaidOut(elementWithHeight([0, 0, 120]), () => {
      calls += 1;
    });

    runFrames(2);
    assert.equal(calls, 0);

    runFrames(5);
    assert.equal(calls, 1);
  });

  it('gives up when the element never gets a height', () => {
    let calls = 0;
    whenLaidOut(elementWithHeight([0]), () => {
      calls += 1;
    });

    runFrames(200);

    assert.equal(calls, 0);
    assert.equal(frames.size, 0);
  });

  it('does not call back after being cancelled', () => {
    let calls = 0;
    const cancel = whenLaidOut(elementWithHeight([0, 120]), () => {
      calls += 1;
    });

    runFrames(1);
    cancel();
    runFrames(5);

    assert.equal(calls, 0);
  });
});
