// Melo's logo as vectors so the navy can follow the theme. The mark (the hull
// and mast) and its brass keel fin are kept from the original logo; the brass
// fin is the one constant colour. Letters follow the mark's straight cuts.

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 2742 852" className={className} role="img" aria-label="Melo">
      <g fill="currentColor">
        <polygon points="170,11 234,11 467,411 616,411 616,532 67,532 11,503 11,439 67,411 170,411" />
        {/* M */}
        <polygon points="720,532 720,11 841,11 980,250 1119,11 1240,11 1240,532 1119,532 1119,232 1012,416 948,416 841,232 841,532" />
        {/* E */}
        <polygon points="1340,11 1741,11 1741,114 1488,114 1488,216 1719,216 1719,316 1488,316 1488,429 1745,429 1745,532 1340,532" />
        {/* L */}
        <polygon points="1845,11 1966,11 1966,427 2167,427 2167,532 1845,532" />
        {/* O */}
        <path
          fillRule="evenodd"
          d="M2357,11 H2637 L2727,101 V442 L2637,532 H2357 L2267,442 V101 Z M2412,114 H2582 L2606,138 V405 L2582,429 H2412 L2388,405 V138 Z"
        />
      </g>
      <polygon fill="var(--accent)" points="156,486 248,486 221,838 184,838" />
    </svg>
  );
}

export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 500 500" className={className} aria-hidden="true">
      <polygon fill="currentColor" points="64,47 436,47 436,97 391,176 285,176 285,341 215,341 215,176 108,176 64,97" />
      <polygon fill="var(--accent)" points="215,341 285,341 266,451 234,451" />
    </svg>
  );
}
