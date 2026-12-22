// The board's own line icons, drawn like components/ui/icons: 16px grid, 1.75 strokes, currentColor.
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, className, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      className={[size >= 14 ? 'icon' : '', className ?? ''].filter(Boolean).join(' ') || undefined}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Two arrows passing: this goes from one place to another. */
export const IconMove = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M2.5 5.5h10.5M10.5 3 13 5.5 10.5 8M13.5 10.5H3M5.5 8 3 10.5 5.5 13" />
  </Svg>
);
export const IconChecklist = (p: P) => (
  <Svg {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
    <path d="M5.5 8.2 7.2 10l3.3-3.8" />
  </Svg>
);
export const IconComment = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M2.5 3.5h11v7.5H7l-3 2.5v-2.5H2.5z" />
  </Svg>
);
export const IconFinished = (p: P) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M5.5 8.2 7.2 10l3.3-3.8" />
  </Svg>
);
