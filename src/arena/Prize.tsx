/** One small vector illustration for both the invitation and the results. */
export function Prize() {
  return <svg className="ra-prize" viewBox="0 0 128 130" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="ra-metal" x1="0" y1="0" x2="1" y2=".18">
        <stop stopColor="#ffae28"/><stop offset=".28" stopColor="#fff8b3"/>
        <stop offset=".55" stopColor="#ffcd4c"/><stop offset="1" stopColor="#f38115"/>
      </linearGradient>
      <linearGradient id="ra-bowl" x1=".2" y1="0" x2=".66" y2="1">
        <stop stopColor="#fff5a5"/><stop offset=".42" stopColor="#ffcf41"/>
        <stop offset=".83" stopColor="#ff9c17"/><stop offset="1" stopColor="#d4560c"/>
      </linearGradient>
      <linearGradient id="ra-base" x2="0" y2="1">
        <stop stopColor="#704436"/><stop offset=".3" stopColor="#50292c"/><stop offset="1" stopColor="#29172b"/>
      </linearGradient>
    </defs>
    <ellipse cx="64" cy="117" rx="38" ry="6" fill="#052229" opacity=".34"/>
    <path d="M38 28H10Q9 65 45 67M90 28H118Q119 65 83 67" stroke="#c7591d" strokeWidth="11" strokeLinejoin="round"/>
    <path d="M38 25H10Q9 62 45 64M90 25H118Q119 62 83 64" stroke="url(#ra-metal)" strokeWidth="8" strokeLinejoin="round"/>
    <path d="M29 24H8q0 17 10 26M104 24h12q0 17-10 26" stroke="#fff5ae" strokeWidth="2.6" strokeLinecap="round"/>
    <path d="M56 73Q60 94 43 96V101H85V96Q68 94 72 73Z" fill="url(#ra-metal)" stroke="#e5841c" strokeWidth="2"/>
    <path d="M25 21Q26 78 64 82Q102 78 103 21Z" fill="url(#ra-bowl)" stroke="#ffcb4c" strokeWidth="2"/>
    <path d="M95 25Q92 62 66 76Q98 71 101 24Z" fill="#e56810" opacity=".58"/>
    <path d="M32 26Q33 45 40 56" stroke="#fff9c6" strokeWidth="5" strokeLinecap="round"/>
    <path d="M64 28L71 41L86 43L75 54L78 69L64 62L50 69L53 54L42 43L57 41Z" fill="#dc6811" stroke="#ffed7c" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M64 32L70 43L81 45L73 52L75 64L64 58L53 64L55 52L47 45L59 43Z" fill="#fff1a0"/>
    <path d="M64 32L64 49L47 45L59 43Z" fill="white"/>
    <path d="M64 49L75 64L64 58L53 64Z" fill="#ffc13d"/>
    <rect x="20" y="12" width="88" height="12" rx="6" fill="#de6f0d"/>
    <rect x="20" y="10" width="88" height="11" rx="5.5" fill="url(#ra-metal)" stroke="#ffe388" strokeWidth="1.5"/>
    <path d="M27 13H77" stroke="#fffbd8" strokeWidth="3" strokeLinecap="round"/>
    <rect x="36" y="96" width="56" height="19" rx="5" fill="url(#ra-base)" stroke="#dc8319" strokeWidth="2"/>
    <rect x="49" y="101" width="30" height="9" rx="2" fill="url(#ra-metal)"/>
    <rect x="31" y="113" width="66" height="5" rx="2.5" fill="url(#ra-metal)"/>
  </svg>;
}
