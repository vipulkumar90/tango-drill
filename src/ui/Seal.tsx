/** Procedural artwork: a vermilion hanko seal and a stamp-book page. All SVG, colours from tokens. */

/** The seal that lands when a word loses its furigana. Decorative: the .change text carries the meaning. */
export function Seal({ className }: { className?: string }) {
  return (
    <svg
      className={`seal ${className ?? ''}`.trim()}
      viewBox="0 0 96 96"
      aria-hidden="true"
      focusable="false"
    >
      <filter id="seal-rough" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
        <feDisplacementMap in="SourceGraphic" scale="2.4" />
      </filter>
      <g filter="url(#seal-rough)">
        <circle cx="48" cy="48" r="44" fill="var(--shu)" />
        <circle cx="48" cy="48" r="37" fill="none" stroke="var(--on-shu)" strokeWidth="2.2" />
        <text
          x="48"
          y="49"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="46"
          fill="var(--on-shu)"
        >
          済
        </text>
      </g>
    </svg>
  )
}

/** Empty-state art: an open stamp book, one stamp pressed, the rest waiting. */
export function StampBook({ className }: { className?: string }) {
  const hole = (cx: number, cy: number, on = false) =>
    on ? (
      <circle cx={cx} cy={cy} r="13" fill="var(--shu)" />
    ) : (
      <circle
        cx={cx}
        cy={cy}
        r="13"
        fill="none"
        stroke="var(--muted)"
        strokeWidth="1.6"
        strokeDasharray="3 4"
      />
    )
  return (
    <svg
      className={`art ${className ?? ''}`.trim()}
      viewBox="0 0 220 140"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 22h94v100H12zM114 22h94v100h-94z"
        fill="var(--surface)"
        stroke="var(--ink)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M110 18v108" stroke="var(--ink)" strokeWidth="2" />
      {hole(40, 52, true)}
      {hole(80, 52)}
      {hole(40, 94)}
      {hole(80, 94)}
      {hole(142, 52)}
      {hole(182, 52)}
      {hole(142, 94)}
      {hole(182, 94)}
      <path
        d="M33 52l5 5 9-10"
        fill="none"
        stroke="var(--on-shu)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
