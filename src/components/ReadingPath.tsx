/**
 * The reading path: the reader's books as stops on a winding dashed trail. Finished books carry a
 * tick, the current one glows with Shyraq's flame, the next ones wait on paper but open on a tap.
 * Plain SVG and CSS: the trail is drawn in a 100-unit-wide box stretched to the column, with a
 * non-scaling stroke so the dashes keep their size on any screen.
 */
import { Check, Flame } from "lucide-react";
import type { PathNode } from "@/lib/childHome";
import type { Book } from "@/lib/types";
import { BookJacket } from "./BookJacket";
import { BookserIcon } from "./BookserIcon";

const ROW = 132; // px between stops
const LANES = [50, 76, 50, 24]; // horizontal position of each stop, in % of the column

export function ReadingPath({ nodes, books, labels, onOpen }: {
  nodes: PathNode[];
  books: Map<string, Book>;
  labels: { done: string; current: string; next: string; read: (percent: number) => string };
  onOpen: (node: PathNode, from?: HTMLElement | null) => void;
}) {
  const points = [...nodes.map((_, i) => ({ x: LANES[i % LANES.length], y: ROW / 2 + i * ROW })),
    { x: LANES[nodes.length % LANES.length], y: ROW / 2 + nodes.length * ROW - 18 }];
  const height = ROW * nodes.length + ROW / 2;
  const trail = points.slice(1).reduce((d, p, i) => {
    const from = points[i];
    const mid = (from.y + p.y) / 2;
    return `${d} C ${from.x} ${mid} ${p.x} ${mid} ${p.x} ${p.y}`;
  }, `M ${points[0].x} ${points[0].y}`);
  const reached = nodes.findIndex(n => n.state !== "done");
  const doneTrail = reached > 0 ? points.slice(1, reached + 1).reduce((d, p, i) => {
    const from = points[i];
    const mid = (from.y + p.y) / 2;
    return `${d} C ${from.x} ${mid} ${p.x} ${mid} ${p.x} ${p.y}`;
  }, `M ${points[0].x} ${points[0].y}`) : null;
  return <div className="reading-path" style={{ height }}>
    <svg className="reading-trail" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className="trail-base" d={trail} vectorEffect="non-scaling-stroke" />
      {doneTrail && <path className="trail-done" d={doneTrail} vectorEffect="non-scaling-stroke" />}
    </svg>
    <ol className="path-stops">
    {nodes.map((node, i) => {
      const book = books.get(node.bookId);
      const status = node.state === "done" ? labels.done : node.state === "current" ? `${labels.current}, ${labels.read(node.percent)}` : labels.next;
      return <li key={node.bookId} className="path-stop" data-state={node.state} data-lane={i % LANES.length}
        style={{ top: points[i].y, left: `${points[i].x}%` }}>
        <button type="button" className="path-node" onClick={event => onOpen(node, event.currentTarget)} aria-label={`${node.title}: ${status}`}>
          <span className="path-cover">{book ? <BookJacket book={book} sizes="96px" /> : <BookserIcon value="book" size={56} />}</span>
          {node.state === "done" && <span className="path-mark path-done" aria-hidden="true"><Check size={18} strokeWidth={3.2} /></span>}
          {node.state === "current" && <span className="path-mark path-current" aria-hidden="true"><Flame size={18} strokeWidth={2.6} fill="currentColor" /></span>}
          {node.state === "current" && node.percent > 0 && <span className="path-percent" aria-hidden="true">{node.percent}%</span>}
        </button>
        <span className="path-title" aria-hidden="true">{node.title}</span>
      </li>;
    })}
    <li className="path-stop path-goal" aria-hidden="true" style={{ top: points[nodes.length].y, left: `${points[nodes.length].x}%` }}>
      <BookserIcon value="star" size={52} />
    </li>
    </ol>
  </div>;
}
