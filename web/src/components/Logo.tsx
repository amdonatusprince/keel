// Keel's logo, redrawn from keel-logo.png as vectors so the navy can follow
// the theme. The brass keel fin is the one constant.

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 2576 852" className={className} role="img" aria-label="Keel">
      <g fill="currentColor">
        <polygon points="170,11 234,11 467,411 616,411 616,532 67,532 11,503 11,439 67,411 170,411" />
        <polygon points="720,11 841,11 841,245 1029,11 1177,11 970,259 1185,532 1036,532 841,276 841,532 720,532" />
        <polygon points="1226,11 1627,11 1627,114 1374,114 1374,216 1605,216 1605,316 1374,316 1374,429 1631,429 1631,532 1226,532" />
        <polygon points="1733,11 2134,11 2134,114 1881,114 1881,216 2112,216 2112,316 1881,316 1881,429 2138,429 2138,532 1733,532" />
        <polygon points="2239,11 2360,11 2360,427 2561,427 2561,532 2239,532" />
      </g>
      <polygon fill="var(--brass)" points="156,486 248,486 221,838 184,838" />
    </svg>
  );
}

export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 500 500" className={className} aria-hidden="true">
      <polygon fill="currentColor" points="64,47 436,47 436,97 391,176 285,176 285,341 215,341 215,176 108,176 64,97" />
      <polygon fill="var(--brass)" points="215,341 285,341 266,451 234,451" />
    </svg>
  );
}
