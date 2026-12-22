import type { SVGProps } from 'react';

// Small hand-drawn set on a 16px grid, 1.75px strokes, currentColor. Decorative unless a label is given.
// Line icons grow to 20px on touch. Those that point somewhere are mirrored in right-to-left (globals.css).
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

export const IconSearch = (p: P) => (
  <Svg {...p}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5 14 14" />
  </Svg>
);
export const IconPlus = (p: P) => (
  <Svg {...p}>
    <path d="M8 3v10M3 8h10" />
  </Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Svg>
);
export const IconChevronDown = (p: P) => (
  <Svg {...p}>
    <path d="M4 6l4 4 4-4" />
  </Svg>
);
export const IconChevronRight = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M6 4l4 4-4 4" />
  </Svg>
);
export const IconChevronLeft = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M10 4L6 8l4 4" />
  </Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Svg>
);
export const IconGrip = (p: P) => (
  <Svg {...p}>
    <circle cx="6" cy="4" r="0.6" />
    <circle cx="10" cy="4" r="0.6" />
    <circle cx="6" cy="8" r="0.6" />
    <circle cx="10" cy="8" r="0.6" />
    <circle cx="6" cy="12" r="0.6" />
    <circle cx="10" cy="12" r="0.6" />
  </Svg>
);
export const IconSidebar = (p: P) => (
  <Svg data-mirror {...p}>
    <rect x="2" y="3" width="12" height="10" rx="1" />
    <path d="M6 3v10" />
  </Svg>
);
export const IconList = (p: P) => (
  <Svg {...p}>
    <path d="M3 4h10M3 8h10M3 12h10" />
  </Svg>
);
export const IconBoard = (p: P) => (
  <Svg data-mirror {...p}>
    <rect x="2" y="3" width="3" height="10" rx="0.5" />
    <rect x="6.5" y="3" width="3" height="7" rx="0.5" />
    <rect x="11" y="3" width="3" height="5" rx="0.5" />
  </Svg>
);
export const IconArchive = (p: P) => (
  <Svg {...p}>
    <rect x="2" y="3" width="12" height="3" rx="0.5" />
    <path d="M3 6v7h10V6M6.5 9h3" />
  </Svg>
);
export const IconDots = (p: P) => (
  <Svg {...p}>
    <circle cx="3.5" cy="8" r="0.7" />
    <circle cx="8" cy="8" r="0.7" />
    <circle cx="12.5" cy="8" r="0.7" />
  </Svg>
);
export const IconFilter = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
  </Svg>
);
export const IconSettings = (p: P) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="2" />
    <path d="M8 2.5v1.2M8 12.3v1.2M2.5 8h1.2M12.3 8h1.2M4.1 4.1l.85.85M11.05 11.05l.85.85M4.1 11.9l.85-.85M11.05 4.95l.85-.85" />
  </Svg>
);
export const IconUndo = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M5 4L2.5 6.5 5 9" />
    <path d="M3 6.5h6.5a4 4 0 010 8H7" />
  </Svg>
);
export const IconHelp = (p: P) => (
  <Svg data-mirror {...p}>
    <circle cx="8" cy="8" r="6" />
    <path d="M6.3 6.3a1.8 1.8 0 113 1.4c-.7.5-1.3.8-1.3 1.7M8 11.6v.1" />
  </Svg>
);
export const IconLink = (p: P) => (
  <Svg {...p}>
    <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1" />
  </Svg>
);
export const IconArrowLeft = (p: P) => (
  <Svg data-mirror {...p}>
    <path d="M13 8H3M7 4L3 8l4 4" />
  </Svg>
);
export const IconBell = (p: P) => (
  <Svg {...p}>
    <path d="M4 11V7a4 4 0 018 0v4l1 1.5H3zM6.8 14.2h2.4" />
  </Svg>
);
export const IconTick = (p: P) => (
  <Svg {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
    <path d="M5.5 8.2l1.8 1.8 3.4-4" />
  </Svg>
);
export const IconGlobe = (p: P) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="6" />
    <path d="M2 8h12M8 2c-4 3.5-4 8.5 0 12M8 2c4 3.5 4 8.5 0 12" />
  </Svg>
);
