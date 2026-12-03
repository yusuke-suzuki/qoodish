import type { Theme } from '@mui/material';

type Options = {
  property?: 'transform' | 'opacity';
  collapsed?: boolean;
};

// Styles that make an element, rendered `offset` pixels away from the point it
// was spread from, emerge from that point as it first appears, and go back to
// it once collapsed.
export function spreadFrom(
  offset: { x: number; y: number },
  { property = 'transform', collapsed = false }: Options = {}
) {
  const atPoint =
    property === 'transform'
      ? { transform: `translate(${-offset.x}px, ${-offset.y}px)` }
      : { opacity: 0 };

  return (theme: Theme) => ({
    transition: theme.transitions.create(property, {
      duration: theme.transitions.duration.shorter,
      easing: collapsed
        ? theme.transitions.easing.easeIn
        : theme.transitions.easing.easeOut
    }),
    '@starting-style': atPoint,
    ...(collapsed ? atPoint : {}),
    '@media (prefers-reduced-motion: reduce)': {
      transition: 'none'
    }
  });
}
