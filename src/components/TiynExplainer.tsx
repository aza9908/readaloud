import { ChevronDown, Coins } from "lucide-react";
import { COMPLETION_BONUS, DAILY_SOFT_CAP, OVER_CAP_RATE, WORD_VALUE_BY_AGE } from "@/lib/coins";

const bonuses = Object.values(COMPLETION_BONUS);

/**
 * For parents: what tiyn are, how a child earns them and where they go. The numbers come from
 * coins.ts, so this text cannot drift from the real economy.
 */
export function TiynExplainer() {
  return <details className="card tiyn-explainer">
    <summary>
      <Coins size={19} aria-hidden="true" />
      <span>Что такое тиыны?</span>
      <ChevronDown className="tiyn-chevron" size={18} aria-hidden="true" />
    </summary>
    <div className="tiyn-explainer-body">
      <p>Тиыны это награда за чтение вслух. Ребёнок получает тиыны за каждое верно прочитанное слово, сразу после страницы:
        до 5 лет {WORD_VALUE_BY_AGE[0].value} за слово, в 6–7 лет {WORD_VALUE_BY_AGE[1].value}, с 8 лет {WORD_VALUE_BY_AGE[2].value}.
        Малыш читает медленнее, поэтому слово стоит для него дороже, а минута чтения в любом возрасте приносит примерно одинаково.
        За дочитанную книгу есть бонус: от {Math.min(...bonuses)} до {Math.max(...bonuses)} тиынов, чем сложнее книга, тем больше.</p>
      <p>Повторное чтение уже оплаченной страницы тиынов не даёт, так что накрутить их нельзя.
        После {DAILY_SOFT_CAP} тиынов за день ставка снижается до {Math.round(OVER_CAP_RATE * 100)}%, а на следующий день снова полная.</p>
      <p>Потратить тиыны можно двумя способами:</p>
      <ul>
        <li><strong>Магазин героев.</strong> Ребёнок сам покупает нового героя, тиыны списываются сразу.</li>
        <li><strong>Ваши награды.</strong> Вы добавляете их ниже в разделе «Награды за монеты» и назначаете цену. Ребёнок отправляет просьбу, а тиыны списываются только после вашего подтверждения.</li>
      </ul>
      <p>Тиыны нельзя купить за деньги: их можно только заработать чтением.</p>
    </div>
  </details>;
}
