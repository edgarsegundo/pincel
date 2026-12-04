import type { Box, Vec2, WhiteboardObject } from '../core/types';
import { bounds, canLabel, labelBoxOf } from './index';
import { labelTextBox } from './text';

/** Lado da alça de arrastar, em pixels de tela. */
export const GRIP_PX = 26;

/** As alças acompanham o zoom (crescem e encolhem com o desenho), mas só dentro de um limite, para não sumirem nem tomarem a tela. */
export const handleScale = (zoom: number) => Math.min(1.8, Math.max(0.6, zoom));

/** Alça no canto superior esquerdo, logo fora da caixa do objeto (coordenadas do quadro). */
export function gripBox(o: WhiteboardObject, zoom: number): Box {
  const k = handleScale(zoom), b = bounds(o), s = (GRIP_PX * k) / zoom, overlap = (4 * k) / zoom;
  return { x: b.x - s + overlap, y: b.y - s + overlap, w: s, h: s };
}

/** Alça de redimensionar: canto inferior direito da caixa que envolve a seleção. */
export function resizeHandle(objects: WhiteboardObject[], selection: string[], zoom: number): { box: Box; anchor: Vec2; bounds: Box } | null {
  if (!selection.length) return null;
  const ids = new Set(selection);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of objects) {
    if (!ids.has(o.id)) continue;
    const b = bounds(o);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  if (x0 === Infinity) return null;
  const k = handleScale(zoom), s = (GRIP_PX * k) / zoom, overlap = (4 * k) / zoom;
  return { box: { x: x1 - overlap, y: y1 - overlap, w: s, h: s }, anchor: [x0, y0], bounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

export const inBox = (b: Box, p: Vec2) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;

/** Alça do tamanho do texto de um rótulo: canto inferior direito do texto, independente da forma. */
export function labelHandle(o: WhiteboardObject, zoom: number): { box: Box; center: Vec2 } | null {
  if (!canLabel(o)) return null;
  const t = labelTextBox(o as never, labelBoxOf(o));
  if (!t) return null;
  const s = (22 * handleScale(zoom)) / zoom;
  return { box: { x: t.x + t.w - s / 2, y: t.y + t.h - s / 2, w: s, h: s }, center: [t.x + t.w / 2, t.y + t.h / 2] };
}

/** Alça de texto da seleção única (só ela aparece, para não poluir). */
export function selectedLabelHandle(objects: WhiteboardObject[], selection: string[], zoom: number) {
  if (selection.length !== 1) return null;
  const o = objects.find((x) => x.id === selection[0]);
  const h = o && labelHandle(o, zoom);
  return o && h ? { o, ...h } : null;
}
