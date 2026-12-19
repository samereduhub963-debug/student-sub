import { useTranslation } from 'react-i18next';
import { Check, Palette } from 'lucide-react';
import { PALETTES, swatchFor } from '@/lib/theme';
import { useThemePreferences } from '@/hooks/useThemePreferences';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/radix';
import { cn } from '@/lib/utils';

const LABEL_KEY = {
  monochrome: 'paletteMonochrome',
  purple: 'palettePurple',
  blue: 'paletteBlue',
  orange: 'paletteOrange',
};

/** Two-color split swatch that shows a palette's accent colors. */
export function PaletteSwatch({ palette, mode = 'light', className }) {
  const sw = swatchFor(palette, mode);
  return (
    <span
      className={cn('palette-swatch h-8 w-8 shrink-0', className)}
      style={{ backgroundColor: sw.bg }}
      aria-hidden="true"
    >
      <span style={{ backgroundColor: sw.accent }} />
      <span style={{ backgroundColor: sw.accent2 }} />
    </span>
  );
}

/** Full palette picker with four swatches and descriptions. Used in Settings. */
export function PalettePicker({ value, onChange, mode = 'light', className }) {
  const { t } = useTranslation();
  return (
    <div
      role="radiogroup"
      aria-label={t('settings.palette')}
      className={cn('grid grid-cols-1 gap-2 min-[420px]:grid-cols-2', className)}
    >
      {PALETTES.map((palette) => {
        const active = palette === value;
        const label = t(`settings.${LABEL_KEY[palette]}`);
        return (
          <button
            key={palette}
            type="button"
            role="radio"
            aria-checked={active}
            title={label}
            onClick={() => onChange?.(palette)}
            className={cn(
              'flex items-center gap-3 rounded-xl border bg-background p-3 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              active && 'border-primary ring-2 ring-primary ring-offset-2 ring-offset-background',
            )}
          >
            <PaletteSwatch palette={palette} mode={mode} className="h-9 w-9" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{label}</span>
              <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                {t(`settings.${LABEL_KEY[palette]}Desc`)}
              </span>
            </span>
            {active ? <Check className="h-4 w-4 shrink-0 text-primary" strokeWidth={2.4} aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Compact palette dropdown for the header and onboarding. */
export function PaletteMenu({ className }) {
  const { t } = useTranslation();
  const { theme, themePalette, setPalette } = useThemePreferences();
  const accent = swatchFor(themePalette, theme).accent;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('settings.palette')}
          title={t('settings.palette')}
          className={cn(
            'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-background text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className,
          )}
        >
          <Palette className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
          <span
            className="absolute end-0.5 top-0.5 h-2 w-2 rounded-full border border-background"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>{t('settings.palette')}</DropdownMenuLabel>
        {PALETTES.map((palette) => {
          const active = palette === themePalette;
          return (
            <DropdownMenuItem
              key={palette}
              onSelect={() => setPalette(palette)}
              className={cn('gap-2.5', active && 'bg-accent font-semibold')}
            >
              <PaletteSwatch palette={palette} mode={theme} className="h-5 w-5" />
              <span className="flex-1 truncate text-xs">{t(`settings.${LABEL_KEY[palette]}`)}</span>
              {active ? <Check className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default PalettePicker;
