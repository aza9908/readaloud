import { useId } from "react";

/**
 * «Книжный червь»: an original worm peeking out of an open book.
 * Drawn to sit next to the enamel-and-brass award miniatures (teal cover, brass corners,
 * cream pages, leather-orange worm), so it needs no raster asset.
 */
export function BookwormArt({ size = 24, className = "" }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const ref = (name: string) => `url(#${id}${name})`;
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 224 224" aria-hidden="true" focusable="false"
      data-object="bookworm">
      <defs>
        <linearGradient id={id + "cover"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f8580" /><stop offset="1" stopColor="#154a4c" />
        </linearGradient>
        <linearGradient id={id + "pageL"} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fdf4df" /><stop offset=".72" stopColor="#f5e6c6" /><stop offset="1" stopColor="#dcc599" />
        </linearGradient>
        <linearGradient id={id + "pageR"} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#fdf4df" /><stop offset=".72" stopColor="#f5e6c6" /><stop offset="1" stopColor="#dcc599" />
        </linearGradient>
        <linearGradient id={id + "brass"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6dc93" /><stop offset=".55" stopColor="#d5a445" /><stop offset="1" stopColor="#9a6a23" />
        </linearGradient>
        <linearGradient id={id + "worm"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6b25a" /><stop offset=".55" stopColor="#e2823a" /><stop offset="1" stopColor="#b9541f" />
        </linearGradient>
        <radialGradient id={id + "head"} cx=".36" cy=".3" r=".8">
          <stop offset="0" stopColor="#fbc874" /><stop offset=".6" stopColor="#e88a3c" /><stop offset="1" stopColor="#bb5620" />
        </radialGradient>
        <radialGradient id={id + "hole"} cx=".5" cy=".4" r=".7">
          <stop offset="0" stopColor="#5b3a1d" /><stop offset="1" stopColor="#8c6335" />
        </radialGradient>
      </defs>

      {/* Soft ground shadow, as under the other miniatures. */}
      <ellipse cx="112" cy="196" rx="84" ry="9" fill="#3b2a12" opacity=".14" />

      {/* Cover with brass corners. */}
      <path d="M17 104c0-6 5-10 11-9l84 13 84-13c6-1 11 3 11 9v70c0 5-3 9-8 10l-87 14-87-14c-5-1-8-5-8-10z" fill={ref("cover")} />
      <path d="M17 104c0-6 5-10 11-9l84 13 84-13c6-1 11 3 11 9v70c0 5-3 9-8 10l-87 14-87-14c-5-1-8-5-8-10z" fill="none" stroke="#0e3a3c" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M17 118v-14c0-6 5-10 11-9l12 2z" fill={ref("brass")} />
      <path d="M207 118v-14c0-6-5-10-11-9l-12 2z" fill={ref("brass")} />
      <path d="M17 162v12c0 5 3 9 8 10l13 2z" fill={ref("brass")} />
      <path d="M207 162v12c0 5-3 9-8 10l-13 2z" fill={ref("brass")} />

      {/* Page blocks: a few page edges, then the top sheets. */}
      <path d="M27 104l85 14v72l-85-14z" fill="#e3cfa3" />
      <path d="M197 104l-85 14v72l85-14z" fill="#e3cfa3" />
      <path d="M27 172l85 14M27 166l85 14M197 172l-85 14M197 166l-85 14" stroke="#b99b63" strokeWidth="1.3" fill="none" opacity=".8" />
      <path d="M27 92c30-7 60-3 85 12v66c-25-13-55-17-85-10z" fill={ref("pageL")} />
      <path d="M197 92c-30-7-60-3-85 12v66c25-13 55-17 85-10z" fill={ref("pageR")} />
      <path d="M27 92c30-7 60-3 85 12 25-15 55-19 85-12" fill="none" stroke="#b08d4f" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M112 104v68" stroke="#a98549" strokeWidth="2" strokeLinecap="round" />
      {/* Lines of print on the left page. */}
      <path d="M41 106c12-2 22-1 30 1M84 110l9 3" stroke="#b79a69" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".75" />
      {/* Leather ribbon. */}
      <path d="M106 184l-3 26 9-6 9 6-3-26z" fill="#d0672c" stroke="#8f3f16" strokeWidth="1.6" strokeLinejoin="round" />

      {/* The tail pops out of the left page. */}
      <ellipse cx="68" cy="148" rx="16" ry="7.5" fill={ref("hole")} />
      <path d="M69 148c1-12-2-21-10-28" fill="none" stroke="#8f3f16" strokeWidth="19" strokeLinecap="round" />
      <path d="M69 148c1-12-2-21-10-28" fill="none" stroke={ref("worm")} strokeWidth="15.5" strokeLinecap="round" />
      <path d="M60 133c5 1 10 1 14-1" fill="none" stroke="#a84c1b" strokeWidth="1.8" strokeLinecap="round" opacity=".65" />
      <path d="M58 121c2 3 3 6 3 10" fill="none" stroke="#ffe0a1" strokeWidth="3.4" strokeLinecap="round" opacity=".55" />
      <path d="M54 144c6 5 20 6 30 1" fill="none" stroke="#f5e6c6" strokeWidth="5" strokeLinecap="round" />

      {/* The worm rises from the right page. */}
      <ellipse cx="154" cy="146" rx="22" ry="10" fill={ref("hole")} />
      <path d="M154 146c0-26 20-38 6-62-5-9-14-15-24-17" fill="none" stroke="#8f3f16" strokeWidth="35" strokeLinecap="round" />
      <path d="M154 146c0-26 20-38 6-62-5-9-14-15-24-17" fill="none" stroke={ref("worm")} strokeWidth="31" strokeLinecap="round" />
      <path d="M141 122c8 4 20 4 29-1M148 100c8 5 19 5 28 0" fill="none" stroke="#a84c1b" strokeWidth="2.2" strokeLinecap="round" opacity=".65" />
      <path d="M147 88c3 10-4 22-5 36" fill="none" stroke="#ffe0a1" strokeWidth="5" strokeLinecap="round" opacity=".55" />
      <path d="M133 139c9 6 32 7 43 0" fill="none" stroke="#f5e6c6" strokeWidth="6" strokeLinecap="round" />

      {/* Head, glasses and a smile. */}
      <circle cx="130" cy="64" r="34" fill="#8f3f16" />
      <circle cx="130" cy="64" r="32" fill={ref("head")} />
      <ellipse cx="118" cy="46" rx="13" ry="7" fill="#fff3c9" opacity=".5" transform="rotate(-24 118 46)" />
      <ellipse cx="108" cy="74" rx="6.5" ry="4" fill="#e2573a" opacity=".45" />
      <ellipse cx="152" cy="74" rx="6.5" ry="4" fill="#e2573a" opacity=".45" />
      <ellipse cx="117" cy="62" rx="5.4" ry="7.2" fill="#3f1d0c" />
      <ellipse cx="143" cy="62" rx="5.4" ry="7.2" fill="#3f1d0c" />
      <circle cx="115.2" cy="59" r="2.1" fill="#fff8e1" />
      <circle cx="141.2" cy="59" r="2.1" fill="#fff8e1" />
      <path d="M121 78c5 6 13 6 18 0" fill="none" stroke="#3f1d0c" strokeWidth="3.4" strokeLinecap="round" />
      <g fill="#fffbe9" fillOpacity=".22" stroke={ref("brass")} strokeWidth="3.6">
        <circle cx="117" cy="62" r="12.5" /><circle cx="143" cy="62" r="12.5" />
      </g>
      <path d="M129.5 60.5q.5-2 1 0M104.5 60l-7-3M155.5 60l7-3" fill="none" stroke={ref("brass")} strokeWidth="3.6" strokeLinecap="round" />
    </svg>
  );
}
