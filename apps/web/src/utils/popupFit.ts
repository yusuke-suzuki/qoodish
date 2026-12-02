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

export function panToFit(
  popup: Box,
  view: Box,
  margin: number
): { x: number; y: number } {
  return {
    x: overflowBy(
      popup.left,
      popup.right,
      view.left + margin,
      view.right - margin
    ),
    y: overflowBy(
      popup.top,
      popup.bottom,
      view.top + margin,
      view.bottom - margin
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
  margin: number
): void {
  const { x, y } = panToFit(
    element.getBoundingClientRect(),
    map.getDiv().getBoundingClientRect(),
    margin
  );

  if (x !== 0 || y !== 0) {
    map.panBy(x, y);
  }
}
