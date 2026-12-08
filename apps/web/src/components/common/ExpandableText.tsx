import {
  Box,
  Button,
  type SxProps,
  type Theme,
  Typography,
  type TypographyProps
} from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import useDictionary from '../../hooks/useDictionary.ts';

type Props = {
  children: string;
  lines?: number;
  variant?: TypographyProps['variant'];
  sx?: SxProps<Theme>;
};

export default function ExpandableText({
  children,
  lines,
  variant,
  sx
}: Props) {
  const dictionary = useDictionary();

  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  useEffect(() => {
    const text = textRef.current;
    if (!text || !lines || expanded) return;

    const observer = new ResizeObserver(() => {
      setClamped(text.scrollHeight > text.clientHeight);
    });
    observer.observe(text);

    return () => observer.disconnect();
  }, [lines, expanded]);

  return (
    <Box sx={sx}>
      <Typography
        ref={textRef}
        variant={variant}
        sx={{
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          ...(lines &&
            !expanded && {
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: lines,
              overflow: 'hidden'
            })
        }}
      >
        {children}
      </Typography>

      {clamped && !expanded && (
        <Button
          size="small"
          color="secondary"
          onClick={() => setExpanded(true)}
        >
          {dictionary['show more']}
        </Button>
      )}
    </Box>
  );
}
