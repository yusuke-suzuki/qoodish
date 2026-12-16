import {
  alpha,
  Chip,
  type ChipProps,
  type SxProps,
  type Theme
} from '@mui/material';

type Props = ChipProps & {
  tagColor: string | null;
};

type SxEntry = Exclude<SxProps<Theme>, readonly unknown[]>;

export function tagPalette(theme: Theme, tagColor: string) {
  return theme.palette.augmentColor({ color: { main: tagColor } });
}

function tagColorSx(tagColor: string | null, outlined: boolean): SxEntry {
  if (!tagColor) {
    return {};
  }

  if (outlined) {
    return { borderColor: tagColor };
  }

  return (theme) => {
    const palette = tagPalette(theme, tagColor);

    return {
      bgcolor: palette.main,
      color: palette.contrastText,
      // biome-ignore-start lint/plugin: A tag's color is any hex the user picks, so it cannot be a theme palette color that Chip's color prop takes, and Chip offers no slot for its icon or delete icon.
      '& .MuiChip-icon': { color: 'inherit' },
      '& .MuiChip-deleteIcon': {
        color: alpha(palette.contrastText, 0.7),
        '&:hover': { color: palette.contrastText }
      },
      '&.MuiChip-clickable:hover, &.Mui-focusVisible': { bgcolor: palette.dark }
      // biome-ignore-end lint/plugin: See the start of this range.
    };
  };
}

export default function TagChip({ tagColor, variant, sx, ...props }: Props) {
  return (
    <Chip
      variant={variant}
      {...props}
      sx={[
        tagColorSx(tagColor, variant === 'outlined'),
        ...(Array.isArray(sx) ? sx : [sx])
      ]}
    />
  );
}
