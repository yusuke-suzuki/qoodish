type Box = Pick<DOMRect, 'top' | 'right' | 'bottom' | 'left'>;

const LAYOUT_FRAMES = 60;

export type PopupAlign = 'fit' | 'anchor';

function overflowBy(start: number, end: number, min: number, max: number) {
  if (start < min) {
    return start - min;
  }

  if (end > max) {
    return Math.min(end - max, start - min);
  }

  return 0;
}

function overlaps(a: Pick<Box, 'left' | 'right'>, b: Box) {
  return b.left < a.right && b.right > a.left && b.top < b.bottom;
}

function clearOf(
  view: Box,
  popup: Pick<Box, 'left' | 'right'>,
  obstacles: readonly Box[]
): Box {
  const middle = (view.top + view.bottom) / 2;
  const clear = {
    top: view.top,
    right: view.right,
    bottom: view.bottom,
    left: view.left
  };

  for (const obstacle of obstacles) {
    if (!overlaps(popup, obstacle)) {
      continue;
    }

    if ((obstacle.top + obstacle.bottom) / 2 < middle) {
      clear.top = Math.max(clear.top, obstacle.bottom);
    } else {
      clear.bottom = Math.min(clear.bottom, obstacle.top);
    }
  }

  return clear;
}

export function panToFit(
  popup: Box,
  view: Box,
  margin: number,
  obstacles: readonly Box[] = []
): { x: number; y: number } {
  const x = overflowBy(
    popup.left,
    popup.right,
    view.left + margin,
    view.right - margin
  );
  const clear = clearOf(
    view,
    { left: popup.left - x, right: popup.right - x },
    obstacles
  );

  return {
    x,
    y: overflowBy(
      popup.top,
      popup.bottom,
      clear.top + margin,
      clear.bottom - margin
    )
  };
}

export function whenLaidOut(
  element: Pick<Element, 'getBoundingClientRect'>,
  callback: () => void
): () => void {
  let frame = 0;
  let remaining = LAYOUT_FRAMES;

  const check = () => {
    if (element.getBoundingClientRect().height > 0) {
      callback();
    } else if (remaining > 0) {
      remaining -= 1;
      frame = requestAnimationFrame(check);
    }
  };

  frame = requestAnimationFrame(check);

  return () => cancelAnimationFrame(frame);
}

type PannableMap = {
  getDiv: () => Pick<Element, 'getBoundingClientRect'>;
  panBy: (x: number, y: number) => void;
};

export function panIntoView(
  map: PannableMap,
  element: Pick<Element, 'getBoundingClientRect'>,
  margin: number,
  obstacles: readonly Pick<Element, 'getBoundingClientRect'>[] = []
): void {
  const { x, y } = panToFit(
    element.getBoundingClientRect(),
    map.getDiv().getBoundingClientRect(),
    margin,
    obstacles.map((obstacle) => obstacle.getBoundingClientRect())
  );

  if (x !== 0 || y !== 0) {
    map.panBy(x, y);
  }
}
