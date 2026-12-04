import type { ColorToken, Span } from '../core/types';

/** Normaliza: ordena, descarta vazios e junta trechos vizinhos da mesma cor. */
function normalize(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].filter((x) => x.e > x.s).sort((a, b) => a.s - b.s)) {
    const p = out[out.length - 1];
    if (p && p.color === s.color && p.e >= s.s) p.e = Math.max(p.e, s.e);
    else out.push({ ...s });
  }
  return out;
}

/** Pinta [s, e) com a cor. Se for a cor base do objeto, apenas limpa o trecho. */
export function setSpanColor(spans: Span[], s: number, e: number, color: ColorToken, base: ColorToken): Span[] {
  const out: Span[] = [];
  for (const x of spans) {
    if (x.e <= s || x.s >= e) { out.push(x); continue; }
    if (x.s < s) out.push({ ...x, e: s });
    if (x.e > e) out.push({ ...x, s: e });
  }
  if (color !== base) out.push({ s, e, color });
  return normalize(out);
}

/** Acompanha uma edição de texto (prev → next): desloca os trechos; texto digitado dentro ou ao fim de um trecho herda a cor. */
export function adjustSpans(spans: Span[], prev: string, next: string): Span[] {
  if (!spans.length || prev === next) return spans;
  const max = Math.min(prev.length, next.length);
  let p = 0;
  while (p < max && prev[p] === next[p]) p++;
  let q = 0;
  while (q < max - p && prev[prev.length - 1 - q] === next[next.length - 1 - q]) q++;
  const removed = prev.length - p - q, inserted = next.length - p - q, delta = next.length - prev.length;
  const out: Span[] = [];
  for (const x of spans) {
    const s = x.s < p ? x.s : x.s >= p + removed ? x.s + delta : p + inserted;
    const e = x.e < p ? x.e : x.e === p ? (removed === 0 && inserted > 0 && x.s < p ? p + inserted : p) : x.e >= p + removed ? x.e + delta : p;
    if (e > s) out.push({ ...x, s, e });
  }
  return normalize(out);
}

/** Corta os trechos ao tamanho do texto. */
export const clipSpans = (spans: Span[], len: number): Span[] =>
  normalize(spans.map((x) => ({ ...x, s: Math.max(0, x.s), e: Math.min(len, x.e) })));

/** Divide [start, start+len) em pedaços de uma só cor (color null = cor do objeto). */
export function runsOf(spans: Span[], start: number, len: number): { a: number; b: number; color: ColorToken | null }[] {
  const out: { a: number; b: number; color: ColorToken | null }[] = [];
  let i = 0;
  const end = start + len;
  for (const x of spans) {
    if (x.e <= start || x.s >= end) continue;
    const s = Math.max(x.s, start), e = Math.min(x.e, end);
    if (s > start + i) out.push({ a: i, b: s - start, color: null });
    out.push({ a: s - start, b: e - start, color: x.color });
    i = e - start;
  }
  if (i < len) out.push({ a: i, b: len, color: null });
  return out;
}
