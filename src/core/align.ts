import { bounds, translate } from '../shapes';
import { reconnect } from './bindings';
import type { WhiteboardObject } from './types';

export type AlignKind = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'distributeX' | 'distributeY';

/**
 * Alinha (ou distribui) os objetos de `ids` pela caixa que envolve todos eles.
 * Devolve a mesma lista de entrada se nada precisar mudar.
 */
export function alignObjects(objects: WhiteboardObject[], ids: string[], kind: AlignKind): WhiteboardObject[] {
  const sel = objects.filter((o) => ids.includes(o.id));
  if (sel.length < 2 || (kind.startsWith('distribute') && sel.length < 3)) return objects;
  const box = new Map(sel.map((o) => [o.id, bounds(o)]));
  const x0 = Math.min(...sel.map((o) => box.get(o.id)!.x)), x1 = Math.max(...sel.map((o) => box.get(o.id)!.x + box.get(o.id)!.w));
  const y0 = Math.min(...sel.map((o) => box.get(o.id)!.y)), y1 = Math.max(...sel.map((o) => box.get(o.id)!.y + box.get(o.id)!.h));
  const delta = new Map<string, [number, number]>();

  if (kind === 'distributeX' || kind === 'distributeY') {
    const horiz = kind === 'distributeX';
    const start = (id: string) => (horiz ? box.get(id)!.x : box.get(id)!.y);
    const size = (id: string) => (horiz ? box.get(id)!.w : box.get(id)!.h);
    const order = sel.map((o) => o.id).sort((a, b) => start(a) - start(b));
    const total = (horiz ? x1 - x0 : y1 - y0) - order.reduce((s, id) => s + size(id), 0);
    const gap = total / (order.length - 1);
    let pos = horiz ? x0 : y0;
    for (const id of order) {
      const d = pos - start(id);
      delta.set(id, horiz ? [d, 0] : [0, d]);
      pos += size(id) + gap;
    }
  } else {
    for (const o of sel) {
      const b = box.get(o.id)!;
      const d: [number, number] = [0, 0];
      if (kind === 'left') d[0] = x0 - b.x;
      else if (kind === 'right') d[0] = x1 - (b.x + b.w);
      else if (kind === 'centerX') d[0] = (x0 + x1) / 2 - (b.x + b.w / 2);
      else if (kind === 'top') d[1] = y0 - b.y;
      else if (kind === 'bottom') d[1] = y1 - (b.y + b.h);
      else d[1] = (y0 + y1) / 2 - (b.y + b.h / 2);
      delta.set(o.id, d);
    }
  }

  const moved = new Set<string>();
  const next = objects.map((o) => {
    const d = delta.get(o.id);
    if (!d || (Math.abs(d[0]) < 1e-6 && Math.abs(d[1]) < 1e-6)) return o;
    moved.add(o.id);
    return translate(o, d);
  });
  return moved.size ? reconnect(next, moved) : objects;
}
