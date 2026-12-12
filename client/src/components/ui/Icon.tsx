import type { SVGProps } from 'react';
import { ICON_PATHS, type IconName } from './iconPaths';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'name'> & { name: IconName };

// The one way to draw an icon. Same style for all of them: outline, 24px grid, 1.75 stroke, round ends.
// Icons are decorative by default (hidden from screen readers) because they always sit next to a text
// label or inside a button that has an aria-label; pass `title` to make a standalone icon announced.
export default function Icon({ name, className = 'h-5 w-5', title, ...rest }: IconProps & { title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
      {...rest}
    >
      {ICON_PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
