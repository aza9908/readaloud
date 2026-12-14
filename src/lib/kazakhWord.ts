/** Some CTC and streaming results put spaces inside a Kazakh word.
 * Consume only adjacent fragments that reconstruct every letter in order.
 * The caller checks exact single tokens and decides whether to give credit. */
export function kazakhSplitWidth(target: string, heard: string[], offset: number) {
  let joined = heard[offset];
  if (target.length < 5 || !joined || !target.startsWith(joined)) return 0;
  for (let width = 2; width <= 3 && offset + width <= heard.length; width++) {
    const part = heard[offset + width - 1];
    if (!part) break;
    joined += part;
    if (joined === target) return width;
    if (!target.startsWith(joined)) break;
  }
  return 0;
}
