import { FONT_PX_MAX, FONT_PX_MIN, textPx, type Box, type ColorToken, type Span, type Text, type Vec2 } from '../core/types';
import { runsOf } from './spans';

export const FONT_FAMILY = "Caveat, 'Segoe Print', cursive";
export const LINE_HEIGHT = 1.25;
export const textFont = (px: number) => `500 ${px}px ${FONT_FAMILY}`;

let mctx: CanvasRenderingContext2D | null = null;
const measureCtx = () => (mctx ??= document.createElement('canvas').getContext('2d')!);
const widthCache = new Map<string, number>();
export const clearTextCache = () => widthCache.clear();

function lineWidth(font: string, line: string) {
  const key = font + '|' + line;
  let w = widthCache.get(key);
  if (w === undefined) {
    const c = measureCtx();
    c.font = font;
    w = c.measureText(line).width;
    if (widthCache.size > 2000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

export const text = {
  type: 'text' as const,
  bounds(o: Text): Box {
    const lines = o.text.split('\n');
    const font = textFont(textPx(o));
    const w = Math.max(...lines.map((l) => lineWidth(font, l)), 4);
    return { x: o.x, y: o.y, w, h: lines.length * textPx(o) * LINE_HEIGHT };
  },
  hitTest(o: Text, p: Vec2, tol: number) {
    const b = text.bounds(o);
    return p[0] >= b.x - tol && p[0] <= b.x + b.w + tol && p[1] >= b.y - tol && p[1] <= b.y + b.h + tol;
  },
  translate(o: Text, d: Vec2): Text {
    return { ...o, x: o.x + d[0], y: o.y + d[1] };
  },
  scale(o: Text, a: Vec2, sx: number, sy: number): Text {
    const k = Math.max(sx, sy);
    const fontPx = Math.min(FONT_PX_MAX, Math.max(FONT_PX_MIN, textPx(o) * k));
    return { ...o, fontPx, x: a[0] + (o.x - a[0]) * k, y: a[1] + (o.y - a[1]) * k };
  },
};

type ColorOf = (c: ColorToken) => string;

/** Desenha uma linha; com trechos coloridos, pinta cada pedaço na sua cor (a cor base é o fillStyle atual). */
function drawLine(ctx: CanvasRenderingContext2D, line: string, start: number, x: number, y: number, center: boolean, spans: Span[] | undefined, colorOf: ColorOf | undefined) {
  const runs = spans && colorOf && line ? runsOf(spans, start, line.length) : null;
  if (!runs || (runs.length === 1 && runs[0]!.color === null)) {
    ctx.textAlign = center ? 'center' : 'left';
    ctx.fillText(line, x, y);
    return;
  }
  const base = ctx.fillStyle;
  const total = ctx.measureText(line).width;
  let cx = center ? x - total / 2 : x;
  ctx.textAlign = 'left';
  for (const r of runs) {
    const piece = line.slice(r.a, r.b);
    ctx.fillStyle = r.color ? colorOf!(r.color) : base;
    ctx.fillText(piece, cx, y);
    cx += ctx.measureText(piece).width;
  }
  ctx.fillStyle = base;
}

export function drawText(ctx: CanvasRenderingContext2D, o: Text, colorOf?: ColorOf) {
  const lh = textPx(o) * LINE_HEIGHT;
  ctx.font = textFont(textPx(o));
  ctx.textBaseline = 'middle';
  let start = 0;
  o.text.split('\n').forEach((line, i) => {
    drawLine(ctx, line, start, o.x, o.y + lh * (i + 0.5), false, o.spans, colorOf);
    start += line.length + 1;
  });
  ctx.textAlign = 'left';
}

/** Quebra o texto em linhas que cabem em maxWidth, guardando onde cada linha começa no texto original. */
export function wrapLines(text: string, maxWidth: number, font: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let pos = 0;
  for (const para of text.split('\n')) {
    let line = '', lineStart = pos, ws = pos;
    for (const word of para.split(' ')) {
      if (!line) lineStart = ws;
      const next = line ? line + ' ' + word : word;
      if (line && lineWidth(font, next) > maxWidth) { out.push({ text: line, start: lineStart }); line = word; lineStart = ws; } else line = next;
      ws += word.length + 1;
    }
    out.push({ text: line, start: lineStart });
    pos += para.length + 1;
  }
  return out;
}

/** Quebra o texto em linhas que cabem em maxWidth (respeita quebras manuais). */
export function wrapText(text: string, maxWidth: number, font: string): string[] {
  return wrapLines(text, maxWidth, font).map((l) => l.text);
}

type Labeled = { size: Text['size']; fontPx?: number; label?: { text: string; spans?: Span[] } };

/** Caixa que o texto do rótulo realmente ocupa (centrada na área do rótulo). */
export function labelTextBox(o: Labeled, box: Box): Box | null {
  if (!o.label?.text) return null;
  const font = textFont(textPx(o)), lh = textPx(o) * LINE_HEIGHT;
  const lines = wrapText(o.label.text, box.w, font);
  const w = Math.min(box.w, Math.max(...lines.map((l) => lineWidth(font, l)), 4)), h = lines.length * lh;
  return { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h };
}

export function drawLabel(ctx: CanvasRenderingContext2D, o: Labeled, box: Box, colorOf?: ColorOf) {
  if (!o.label?.text) return;
  const font = textFont(textPx(o));
  const lh = textPx(o) * LINE_HEIGHT;
  const lines = wrapLines(o.label.text, box.w, font);
  ctx.font = font;
  ctx.textBaseline = 'middle';
  const y0 = box.y + box.h / 2 - (lines.length * lh) / 2;
  lines.forEach((l, i) => drawLine(ctx, l.text, l.start, box.x + box.w / 2, y0 + lh * (i + 0.5), true, o.label!.spans, colorOf));
  ctx.textAlign = 'left';
}
