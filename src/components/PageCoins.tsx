import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { CircleDot as Coin } from "lucide-react";

export interface CoinOrigin { left: number; top: number; dx: number; dy: number }

export function coinOrigins(indices: number[]): Record<number, CoinOrigin> {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return {};
  const wallet = document.querySelector("[data-coin-target]")?.getBoundingClientRect();
  if (!wallet) return {};
  return Object.fromEntries(indices.flatMap(index => {
    const rect = document.querySelector('[data-word-index="' + index + '"]')?.getBoundingClientRect();
    if (!rect || !rect.width) return [];
    const left = Math.max(18, Math.min(rect.left + rect.width / 2, window.innerWidth - 18));
    const top = Math.max(wallet.bottom + 18, Math.min(rect.top + rect.height / 2, window.innerHeight - 38));
    return [[index, { left, top, dx: wallet.left + wallet.width / 2 - left, dy: wallet.top + wallet.height / 2 - top }]];
  }));
}

export function PageCoins({ coins, origins, event }: { coins: number; origins: CoinOrigin[]; event: number }) {
  return <>
    <div className="reader-coin-award" role="status"><Coin size={19} aria-hidden="true" />+{coins} за прочитанные слова</div>
    {origins.length > 0 && createPortal(<div className="reader-coin-flight" aria-hidden="true" key={event}>
      {origins.map(({ left, top, dx, dy }, index) => <span key={index} style={{
        left, top, "--coin-x": dx + "px", "--coin-y": dy + "px",
        "--coin-delay": Math.min(index * 24, 950) + "ms",
      } as CSSProperties}><Coin size={19} strokeWidth={2.4} /></span>)}
    </div>, document.body)}
  </>;
}
