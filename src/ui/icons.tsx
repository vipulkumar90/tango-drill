import type { ReactNode } from 'react'

/** Small hand-made icon set: 24px grid, 1.9 stroke, round caps. Colour comes from currentColor. */
const P: Record<string, ReactNode> = {
  drill: <path d="M5 6.5h14M5 12h14M5 17.5h8M17 15.5l1.7 2 2.8-3.6" />,
  library: <path d="M4.5 5.5h4v13h-4zM10.5 5.5h4v13h-4zM16.6 6.3l3.6-.9 2 12.2-3.7.9z" />,
  words: <path d="M5 4.5h11l3 3v12H5zM8.5 10h7M8.5 13.5h7M8.5 17h4" />,
  me: <path d="M12 4.5a3.8 3.8 0 1 0 .01 0zM4.5 20c.7-3.8 3.7-5.8 7.5-5.8s6.8 2 7.5 5.8" />,
  deck: <path d="M3.5 8.5l8.5-4 8.5 4-8.5 4zM3.5 12.5l8.5 4 8.5-4M3.5 16.5l8.5 4 8.5-4" />,
  admin: (
    <path d="M12 3.5l7 2.8v5.4c0 4.4-3 7.7-7 8.8-4-1.1-7-4.4-7-8.8V6.3zM9 12l2.2 2.2L15.2 10" />
  ),
  logout: <path d="M9.5 4.5h-4.5v15h4.5M15.5 8l4 4-4 4M19.5 12h-10" />,
  sun: (
    <path d="M12 8a4 4 0 1 0 .01 0zM12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5" />
  ),
  moon: <path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z" />,
  tick: <path d="M4.5 12.8l4.8 4.8L19.5 6.8" />,
  cross: <path d="M6 6l12 12M18 6L6 18" />,
  stamp: <path d="M9 3.5h6v6l2.5 3H6.5l2.5-3zM5 16.5h14v3H5z" />,
}
export type IconName = keyof typeof P

/** Decorative by default (aria-hidden): always pair with visible or sr-only text. */
export function Icon({
  name,
  size = 22,
  className,
}: {
  name: string
  size?: number
  className?: string
}) {
  const d = P[name] ?? P.drill
  return (
    <svg
      className={`ico ${className ?? ''}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {d}
    </svg>
  )
}
