import { createStore } from 'zustand/vanilla';
import { commitFrom, preview, select, store } from '../core/store';
import { rid } from '../core/ids';
import type { Box, Vec2, WhiteboardObject } from '../core/types';
import { screenToBoard } from '../viewport/viewport';
import { blocked } from './text-capture';

export type ShapeKind = 'ellipse' | 'rectangle' | 'triangle' | 'diamond';
export const SHAPE_KEYS: Record<string, ShapeKind> = { KeyC: 'ellipse', KeyR: 'rectangle', KeyT: 'triangle', KeyD: 'diamond' };

/** Menu de formas (Tab): posição na tela onde foi aberto, ou null. */
export const shapeMenu = createStore<{ at: Vec2 | null }>(() => ({ at: null }));
const closeMenu = () => shapeMenu.setState({ at: null });

const DEFAULT_SIZE = 120;
const MOVE_PX = 3;
let pointer: Vec2 | null = null; // última posição do ponteiro (tela)

/** Forma sendo posicionada: acompanha o mouse até o clique (confirma) ou Esc (cancela). */
let placing: { base: WhiteboardObject[]; obj: WhiteboardObject; anchor: Vec2; moved: boolean } | null = null;
export const isPlacing = () => placing !== null;

function build(kind: ShapeKind, b: Box, like: { id: string; seed: number; createdAt: number }): WhiteboardObject {
  const s = store.getState();
  const common = { ...like, color: s.color, size: s.size, ...(s.fill !== 'none' ? { fill: s.fill } : {}) };
  if (kind === 'ellipse') return { ...common, type: 'ellipse', cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2, ry: b.h / 2 };
  if (kind === 'triangle') return { ...common, type: 'triangle', vertices: [[b.x + b.w / 2, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]] };
  return { ...common, type: kind, x: b.x, y: b.y, w: b.w, h: b.h };
}

let kind: ShapeKind = 'rectangle';

export function startPlacing(k: ShapeKind) {
  closeMenu();
  const s = store.getState();
  const [sx, sy] = pointer ?? [window.innerWidth / 2, window.innerHeight / 2];
  const anchor = screenToBoard(s.viewport, sx, sy);
  const z = s.viewport.zoom;
  kind = k;
  const obj = build(k, { x: anchor[0], y: anchor[1], w: DEFAULT_SIZE / z, h: DEFAULT_SIZE / z }, { id: rid(), seed: (Math.random() * 2 ** 31) | 0, createdAt: Date.now() });
  placing = { base: s.objects, obj, anchor, moved: false };
  preview([...s.objects, obj]);
  select([obj.id]);
}

/** O tamanho parte do que a forma já tem (120 px) e cresce ou encolhe conforme o mouse se afasta de onde estava (Shift mantém proporção). */
export function updatePlacing(e: { clientX: number; clientY: number; shiftKey: boolean }) {
  const pl = placing;
  if (!pl) return;
  const v = store.getState().viewport;
  const p = screenToBoard(v, e.clientX, e.clientY);
  let dx = p[0] - pl.anchor[0], dy = p[1] - pl.anchor[1];
  if (!pl.moved && Math.hypot(dx, dy) * v.zoom < MOVE_PX) return;
  pl.moved = true;
  if (e.shiftKey) dx = dy = Math.max(dx, dy);
  const base = DEFAULT_SIZE / v.zoom, min = 10 / v.zoom;
  const box = { x: pl.anchor[0], y: pl.anchor[1], w: Math.max(base + dx, min), h: Math.max(base + dy, min) };
  pl.obj = build(kind, box, pl.obj);
  preview([...pl.base, pl.obj]);
}

export function confirmPlacing() {
  const pl = placing;
  if (!pl) return;
  placing = null;
  commitFrom(pl.base); // um único passo de histórico
}

export function cancelPlacing() {
  const pl = placing;
  if (!pl) return;
  placing = null;
  preview(pl.base);
  select([]);
}

export function initShapeMenu() {
  window.addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY]; }, { passive: true, capture: true });
  window.addEventListener('pointerdown', (e) => {
    if (shapeMenu.getState().at && !(e.target as HTMLElement).closest?.('.shape-menu')) closeMenu();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && placing) { e.preventDefault(); e.stopImmediatePropagation(); cancelPlacing(); return; }
    if (blocked()) return;
    const open = shapeMenu.getState().at;
    if (e.code === 'Tab') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (placing) return;
      if (open) closeMenu();
      else shapeMenu.setState({ at: pointer ?? [window.innerWidth / 2, window.innerHeight / 2] });
      return;
    }
    if (!open) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); return; }
    const k = !e.metaKey && !e.ctrlKey && !e.altKey ? SHAPE_KEYS[e.code] : undefined;
    if (k) { e.preventDefault(); e.stopImmediatePropagation(); startPlacing(k); }
  }, true);
}
