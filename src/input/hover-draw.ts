import { addObject, store } from '../core/store';
import { rid } from '../core/ids';
import type { Freehand, Shape } from '../core/types';
import { convertStroke, morphPoints } from '../recognition/convert';
import { ai } from '../recognition/ai';
import { shapeFromVerdict } from '../recognition/ai/apply';
import { prepareAiRequest } from '../recognition/ai/request';
import { hoverAiPoints, hoverRecognize } from '../recognition/hover';
import { cueFor } from '../recognition/cue';
import { live, showCue, startMorph } from '../render/renderer';
import { toVecs } from '../recognition/prepare';
import { bboxOf } from '../shapes/geometry';
import { screenToBoard } from '../viewport/viewport';
import { settings } from '../settings/settings';
import { blocked } from './text-capture';

type Renderer = { invalidateActive(): void };

const MIN_POINTS = 12;
const MAX_POINTS = 1500; // movimento contínuo muito longo: descarta os pontos mais antigos

/**
 * Modo experimental "desenhar sem clicar": mexer o mouse grava o traço; uma pausa curta fecha o
 * gesto. O reconhecedor local tenta primeiro; se não decidir, a IA (JEV) desempata. Só formas
 * fechadas viram figura (retas e rabiscos soltos são descartados: mexer o mouse é o estado normal).
 */
export function attachHoverDraw(el: HTMLElement, renderer: Renderer) {
  let buf: number[] = []; // x, y, pressão no espaço do quadro (mesmo formato do traço normal)
  let last: [number, number] = [0, 0]; // última posição de tela
  let timer = 0;

  const reset = () => {
    clearTimeout(timer);
    buf = [];
    live.trail = 'ink';
    live.active = false; live.points = []; live.predicted = [];
    renderer.invalidateActive();
  };

  function finish() {
    const points = buf;
    buf = [];
    live.trail = 'ink';
    live.active = false; live.points = []; live.predicted = [];
    renderer.invalidateActive();
    if (points.length < MIN_POINTS * 3) return;

    const s = store.getState();
    const box = bboxOf(toVecs(points));
    const cfg = settings.getState();
    if (Math.max(box.w, box.h) * s.viewport.zoom < cfg.hoverMinSizePx) return;
    const opts = { threshold: cfg.hoverThreshold, closedGap: cfg.hoverMaxGap };
    const mk = (pts: number[]): Freehand => ({ id: rid(), type: 'freehand', color: s.color, size: s.size, seed: (Math.random() * 2 ** 31) | 0, createdAt: Date.now(), points: pts });
    const ctx = { others: s.objects, zoom: s.viewport.zoom };

    const hit = hoverRecognize(points, opts);
    if (hit) {
      const stroke = mk(hit.points);
      const shape = convertStroke(stroke, 'release', ctx, opts);
      if (shape && shape.type !== 'line') commit(stroke, shape);
      return;
    }

    if (!cfg.hoverAi) return;
    const stroke = mk(hoverAiPoints(points, cfg.hoverMaxGap));
    const request = prepareAiRequest(stroke.points);
    if (!request) return;
    const n = stroke.points.length;
    const anchor: [number, number] = [stroke.points[n - 3]! + 10 / s.viewport.zoom, stroke.points[n - 2]! - 10 / s.viewport.zoom];
    void ai.ask({ id: stroke.id, request, anchor, isIntact: () => true }).then((v) => {
      if (!v) return;
      const st = store.getState();
      const shape = shapeFromVerdict(stroke, v, { others: st.objects, zoom: st.viewport.zoom }, 'release');
      if (shape) commit(stroke, shape);
    });
  }

  /** A forma entra no quadro direto (o traço nunca existiu): um único passo de histórico. */
  function commit(stroke: Freehand, shape: Shape) {
    addObject(shape);
    showCue(cueFor(shape, store.getState().objects));
    const m = morphPoints(stroke.points, shape);
    startMorph(m.from, m.to, shape.color, shape.size, shape.id);
    renderer.invalidateActive();
  }

  el.addEventListener('pointermove', (e) => {
    if (!settings.getState().hoverDraw) { if (buf.length) reset(); return; }
    // só mouse/trackpad sem botão pressionado; com botão o desenho normal assume
    if (e.pointerType !== 'mouse' || e.buttons !== 0 || blocked()) { if (buf.length) reset(); return; }

    const step = Math.hypot(e.clientX - last[0], e.clientY - last[1]);
    if (buf.length && step < settings.getState().hoverJitterPx) return; // tremor: não reinicia a pausa
    last = [e.clientX, e.clientY];

    if (!buf.length) {
      const s = store.getState();
      live.color = s.color; live.size = s.size; live.points = buf; live.trail = settings.getState().hoverTrail; live.predicted = []; live.shapePreview = null;
    }
    const [bx, by] = screenToBoard(store.getState().viewport, e.clientX, e.clientY);
    buf.push(bx, by, 0.5);
    if (buf.length > MAX_POINTS * 3) buf.splice(0, 3);
    live.points = buf;
    live.active = true;
    renderer.invalidateActive();

    clearTimeout(timer);
    timer = window.setTimeout(finish, settings.getState().hoverPauseMs);
  });

  // clicar ou sair da área cancela o gesto em andamento (o desenho normal assume o `live`)
  el.addEventListener('pointerdown', () => {
    clearTimeout(timer);
    // Se o desenho normal não assumiu o `live` (arrastar objeto, pan), o rastro do hover não pode ficar na tela.
    live.trail = 'ink';
    if (live.points === buf) { live.active = false; live.points = []; live.predicted = []; }
    buf = [];
  });
  el.addEventListener('pointerleave', () => { if (buf.length) reset(); });
}
