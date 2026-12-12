import "@fontsource/pt-serif/700.css";

/** A pair of small printer's ornaments. The second sprig faces the first. */
function Sprig() {
  return <svg className="reader-sprig" viewBox="0 0 72 28" aria-hidden="true" fill="currentColor">
    <path d="M2 15c24 0 34-8 51 0 5 2 10 3 15 2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M24 13c4-7 10-8 15-8-3 6-9 8-15 8Zm16-1c3-7 12-10 17-10-2 7-10 11-17 10Zm10 2c4 1 9 6 10 12-7-1-11-6-10-12Zm-20 0c4-1 10 2 14 8-6 0-12-3-14-8Z" />
    <path d="m65 4 1.7 3.4L70 9l-3.3 1.6L65 14l-1.7-3.4L60 9l3.3-1.6Z" />
  </svg>;
}

/** The printed title also appears on the public sample and its phone-sized thumbnail. */
export function ReaderTitle({ title }: { title: string }) {
  return <><Sprig /><span>{title}</span><Sprig /></>;
}
