import { addObject, commitFrom, preview, removeObjects, replaceObject, select, setViewport, store } from '../core/store';
import { reconnect } from '../core/bindings';
import { cloneObjects } from '../core/clipboard';
import { rid } from '../core/ids';
import { FONT_PX_MAX, FONT_PX_MIN, textPx } from '../core/types';
import type { Box, Freehand, Shape, Vec2, WhiteboardObject } from '../core/types';
import { detectScribble } from '../gestures/scribble';
import { beautify } from '../recognition/beautify';
import { config } from '../recognition/config';
import { convertStroke, morphPoints } from '../recognition/convert';
import { ai } from '../recognition/ai';
import { shapeFromVerdict } from '../recognition/ai/apply';
import { prepareAiRequest } from '../recognition/ai/request';
import { noteHoldConversion } from '../recognition/learning';
import { cueFor } from '../recognition/cue';
import { fadeOut, live, showCue, startMorph } from '../render/renderer';
import { bounds, canLabel, closedContaining, geomBox, pickAt, scaleObject, translate } from '../shapes';
import { dist } from '../shapes/geometry';
import { gripBox, inBox, resizeHandle, selectedLabelHandle } from '../shapes/grip';
import { panBy, screenToBoard, zoomAt } from '../viewport/viewport';
import { settings, setSetting } from '../settings/settings';
import { attachHoverDraw } from './hover-draw';
import { confirmPlacing, isPlacing, updatePlacing } from './shape-menu';
import { blocked, startEdit, startEditLabel, startNewAt } from './text-capture';

type Renderer = { invalidateActive(): void; invalidateStatic(): void };

const CLICK_PX = 4;
const CLICK_MS = 300;
/** Distância (px de tela) além da caixa do objeto em que o ponteiro já "enxerga" o objeto. */
const HOVER_MARGIN_PX = 56;
/** Seleção múltipla: Cmd (Mac), Ctrl (Windows) ou Shift. */
const multi = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => e.shiftKey || e.metaKey || e.ctrlKey;

interface HoldShape { base: Shape; stroke: Freehand; anchor: Vec2; handle: Vec2; cur: Shape; adjusted: boolean }

export function attachInput(el: HTMLElement, renderer: Renderer) {
  let mode: 'none' | 'draw' | 'pan' | 'move' | 'resize' | 'font' | 'marquee' = 'none';
  let spaceDown = false;
  let lastX = 0, lastY = 0;
  let downX = 0, downY = 0, downT = 0;
  let moved = false;
  let lastShift = false;
  let hitAtDown: WhiteboardObject | undefined;
  let moveBase: WhiteboardObject[] = []; // estado para desfazer
  let moveObjs: WhiteboardObject[] = []; // objetos de partida do arrasto (inclui cópias)
  let dupPending = false;
  let editOnClick = false; // clique simples num objeto já selecionado abre a edição do texto
  let moveStart: Vec2 = [0, 0];
  let marqueeStart: Vec2 = [0, 0];
  let marqueeBase: string[] = [];
  let fontInfo: { id: string; center: Vec2; d0: number; base: number } | null = null;
  let resizeInfo: { anchor: Vec2; w: number; h: number; ids: Set<string> } | null = null;

  // reconhecimento
  let holdTimer = 0;
  let holdAnchor: Vec2 = [0, 0]; // posição de tela onde o ponteiro parou
  let hold: HoldShape | null = null;
  let suppressRelease = false; // cadência de escrita
  let lastStrokeEnd: { t: number; box: Box } | null = null;
  let pointerScreen: Vec2 = [0, 0]; // última posição do ponteiro durante o traço (tela)

  const toBoard = (e: { clientX: number; clientY: number }) => screenToBoard(store.getState().viewport, e.clientX, e.clientY);
  const zoom = () => store.getState().viewport.zoom;
  const tol = () => 4 / zoom();

  const addPoint = (e: PointerEvent, into: number[]) => {
    const [bx, by] = toBoard(e);
    const n = into.length;
    if (n >= 3 && Math.hypot(bx - into[n - 3]!, by - into[n - 2]!) * zoom() < 0.5) return;
    into.push(bx, by, e.pressure || 0.5);
  };

  const makeStroke = (): Freehand => {
    if (live.points.length === 3) live.points.push(live.points[0]! + 0.01, live.points[1]!, live.points[2]!);
    return { id: rid(), type: 'freehand', color: live.color, size: live.size, seed: (Math.random() * 2 ** 31) | 0, createdAt: Date.now(), points: live.points.slice() };
  };

  const ctxFor = () => ({ others: store.getState().objects, zoom: zoom() });

  // ---------- segurar parado ----------
  const armHold = () => {
    clearTimeout(holdTimer);
    holdTimer = window.setTimeout(tryHold, config.holdMs);
  };

  function tryHold() {
    if (mode !== 'draw' || hold || live.points.length < 6) return;
    const stroke = makeStroke();
    const shape = convertStroke(stroke, 'hold', ctxFor());
    if (shape) enterHold(stroke, shape);
    else holdWithAi(stroke); // segurar é intenção explícita: se o local não reconheceu, pergunta à IA
  }

  function enterHold(stroke: Freehand, shape: Shape) {
    if (shape.recognizedFrom!.source === 'local') noteHoldConversion(shape.type, shape.recognizedFrom!.confidence);
    const n = stroke.points.length;
    const last: Vec2 = [stroke.points[n - 3]!, stroke.points[n - 2]!];
    let anchor: Vec2, handle: Vec2;
    if (shape.type === 'line') {
      [anchor, handle] = dist(shape.from, last) > dist(shape.to, last) ? [shape.from, shape.to] : [shape.to, shape.from];
    } else {
      const b = geomBox(shape);
      const corners: Vec2[] = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
      const i = corners.reduce((best, c, k) => (dist(c, last) < dist(corners[best]!, last) ? k : best), 0);
      handle = corners[i]!;
      anchor = corners[(i + 2) % 4]!;
    }
    hold = { base: shape, stroke, anchor, handle, cur: shape, adjusted: false };
    const m = morphPoints(stroke.points, shape);
    startMorph(m.from, m.to, shape.color, shape.size, null);
    live.shapePreview = shape;
    renderer.invalidateActive();
  }

  // ---------- IA (JEV) em segundo plano ----------
  const anchorOf = (points: number[]): Vec2 => {
    const n = points.length, z = zoom();
    return [points[n - 3]! + 10 / z, points[n - 2]! - 10 / z]; // ponto "analisando" ao lado do fim do traço
  };

  function holdWithAi(stroke: Freehand) {
    const request = prepareAiRequest(stroke.points);
    if (!request) return;
    // Ainda segurando? (o ponteiro continua parado e sem soltar)
    const stillHolding = () => mode === 'draw' && !hold && live.active && Math.hypot(pointerScreen[0] - holdAnchor[0], pointerScreen[1] - holdAnchor[1]) <= config.holdMovePx;
    void ai.ask({ id: stroke.id, request, anchor: anchorOf(stroke.points), isIntact: stillHolding }).then((v) => {
      if (!v || !stillHolding()) return;
      const shape = shapeFromVerdict(stroke, v, ctxFor(), 'hold');
      if (shape) enterHold(stroke, shape);
    });
  }

  function releaseWithAi(stroke: Freehand) {
    const request = prepareAiRequest(stroke.points);
    if (!request) return;
    // Só vale se o traço continua exatamente como foi desenhado (não apagado, movido ou refeito).
    const intact = () => store.getState().objects.some((o) => o.id === stroke.id && o.type === 'freehand' && o.points === stroke.points);
    void ai.ask({ id: stroke.id, request, anchor: anchorOf(stroke.points), isIntact: intact }).then((v) => {
      if (!v) return;
      const shape = shapeFromVerdict(stroke, v, ctxFor(), 'release');
      if (shape) applyLateConversion(stroke, shape);
    });
  }

  /** Conversão que chega depois do traço já estar no quadro: um passo de histórico, desfazer restaura o traço. */
  function applyLateConversion(stroke: Freehand, shape: Shape) {
    replaceObject(shape);
    const m = morphPoints(stroke.points, shape);
    startMorph(m.from, m.to, shape.color, shape.size, shape.id);
    showCue(cueFor(shape, store.getState().objects));
  }

  function adjustHold(p: Vec2) {
    const h = hold!;
    h.adjusted = true;
    if (h.base.type === 'line') {
      const isFrom = h.anchor === h.base.from;
      h.cur = { ...h.base, from: isFrom ? h.anchor : p, to: isFrom ? p : h.anchor };
    } else {
      const k = (v: number, a: number, hd: number) => {
        const d = hd - a;
        if (Math.abs(d) < 1e-6) return 1;
        const s = (v - a) / d;
        return Math.abs(s) < 0.05 ? 0.05 * Math.sign(s || 1) : s;
      };
      h.cur = scaleObject(h.base, h.anchor, k(p[0], h.anchor[0], h.handle[0]), k(p[1], h.anchor[1], h.handle[1]));
    }
    live.shapePreview = h.cur;
    renderer.invalidateActive();
  }

  function eraseWithFade(ids: string[]) {
    const set = new Set(ids);
    fadeOut(store.getState().objects.filter((o) => set.has(o.id)));
    removeObjects(ids);
  }

  // ---------- fim do traço ----------
  function commitConversion(stroke: Freehand, shape: Shape, fromHold: boolean) {
    addObject(stroke); // 1º Cmd+Z restaura o traço; o 2º remove
    replaceObject(shape);
    showCue(cueFor(shape, store.getState().objects));
    if (fromHold) { // a animação já rodou quando a forma apareceu; não repetir
      if (live.morph) live.morph.hideId = shape.id;
      return;
    }
    const m = morphPoints(stroke.points, shape);
    startMorph(m.from, m.to, shape.color, shape.size, shape.id);
  }

  function finishStroke(e: PointerEvent) {
    const s = store.getState();
    const now = Date.now();
    const isClick = !moved && now - downT < CLICK_MS;

    if (hold) { // soltou depois de segurar: confirma (e ajusta, se houve arrasto)
      const shape = hold.adjusted ? beautify(hold.cur, ctxFor()) : hold.cur;
      commitConversion(hold.stroke, shape, true);
      if (s.selection.length) select([]);
      return;
    }
    if (isClick && hitAtDown) {
      const id = hitAtDown.id;
      select(lastShift ? (s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]) : [id]);
      return;
    }
    if (isClick) { if (s.selection.length) select([]); return; }
    if (live.points.length < 3) return;

    // rabisco de apagar
    const hits = !settings.getState().scribbleErase ? null : detectScribble(live.points, zoom(), now - downT, s.objects);
    if (hits) { eraseWithFade(hits); return; }

    const stroke = makeStroke();
    const box = bounds(stroke);
    lastStrokeEnd = { t: now, box };
    const bigEnough = Math.max(box.w, box.h) * zoom() >= config.minSizePx;
    const forced = e.shiftKey; // Shift ao soltar força o endireitamento (limiar menor)
    const auto = (settings.getState().autoStraighten && bigEnough && !suppressRelease) || forced;
    const shape = auto ? convertStroke(stroke, forced ? 'hold' : 'release', ctxFor()) : null;
    if (shape) commitConversion(stroke, shape, false);
    else {
      addObject(stroke);
      if (auto) releaseWithAi(stroke); // ambíguo para o reconhecedor local: a IA decide em segundo plano
    }
    if (s.selection.length) select([]);
  }

  // ---------- eventos ----------
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    if (isPlacing()) { confirmPlacing(); return; } // clique confirma o tamanho da forma recém-criada
    lastX = downX = e.clientX; lastY = downY = e.clientY; downT = Date.now(); moved = false; lastShift = multi(e);
    if (e.button === 1 || spaceDown) { mode = 'pan'; return; }
    if (e.button !== 0) return;
    const hovered = live.hoverObjs; // a alça só existe (e só pega clique) enquanto o objeto está em foco
    live.hoverObjs = [];

    const s = store.getState();
    const p = toBoard(e);
    const lh = selectedLabelHandle(s.objects, s.selection, zoom());
    if (lh && inBox(lh.box, p)) { // alça do tamanho do texto do rótulo
      moveBase = s.objects;
      fontInfo = { id: lh.o.id, center: lh.center, d0: Math.max(Math.hypot(p[0] - lh.center[0], p[1] - lh.center[1]), 1), base: textPx(lh.o) };
      mode = 'font';
      live.fontSizing = true;
      return;
    }
    const rh = resizeHandle(s.objects, s.selection, zoom());
    if (rh && inBox(rh.box, p)) { // alça de redimensionar
      moveBase = s.objects;
      resizeInfo = { anchor: rh.anchor, w: Math.max(rh.bounds.w, 1), h: Math.max(rh.bounds.h, 1), ids: new Set(s.selection) };
      mode = 'resize';
      live.resizing = true;
      return;
    }
    const grip = [...s.objects].reverse().find((o) => hovered.includes(o.id) && inBox(gripBox(o, zoom()), p));
    if (grip) { // alça de arrastar: seleciona o objeto (Shift soma à seleção) e já começa a mover
      hitAtDown = grip;
      if (!s.selection.includes(grip.id)) select(multi(e) ? [...s.selection, grip.id] : [grip.id]);
      moveBase = moveObjs = s.objects;
      dupPending = e.altKey;
      mode = 'move';
      moveStart = p;
      return;
    }
    hitAtDown = pickAt(s.objects, p, tol());
    editOnClick = false;

    if (e.metaKey || e.ctrlKey) { // Cmd/Ctrl: clique alterna o objeto; arrastar desenha o retângulo de seleção
      mode = 'marquee';
      marqueeStart = p;
      marqueeBase = s.selection;
      return;
    }

    if (hitAtDown && s.selection.includes(hitAtDown.id) && !multi(e)) {
      moveBase = moveObjs = s.objects;
      dupPending = e.altKey;
      editOnClick = s.selection.length === 1 && !e.altKey && (hitAtDown.type === 'text' || canLabel(hitAtDown));
      mode = 'move';
      moveStart = p;
      return;
    }

    mode = 'draw';
    hold = null;
    live.shapePreview = null;
    live.points = []; live.predicted = [];
    live.color = s.color; live.size = s.size; live.active = true;
    addPoint(e, live.points);
    holdAnchor = pointerScreen = [e.clientX, e.clientY];
    const z = s.viewport.zoom;
    suppressRelease = !!lastStrokeEnd && downT - lastStrokeEnd.t < config.cadenceMs &&
      p[0] > lastStrokeEnd.box.x - config.cadenceRadiusPx / z && p[0] < lastStrokeEnd.box.x + lastStrokeEnd.box.w + config.cadenceRadiusPx / z &&
      p[1] > lastStrokeEnd.box.y - config.cadenceRadiusPx / z && p[1] < lastStrokeEnd.box.y + lastStrokeEnd.box.h + config.cadenceRadiusPx / z;
    armHold();
    renderer.invalidateActive();
  });

  el.addEventListener('pointermove', (e) => {
    if (isPlacing()) { updatePlacing(e); return; }
    if (mode === 'none') {
      const s = store.getState();
      const h = pickAt(s.objects, toBoard(e), tol());
      const lh = selectedLabelHandle(s.objects, s.selection, zoom());
      const onLh = !!lh && inBox(lh.box, toBoard(e));
      if (onLh !== live.hoverFont) { live.hoverFont = onLh; renderer.invalidateActive(); }
      const rh = resizeHandle(s.objects, s.selection, zoom());
      const onRh = !!rh && inBox(rh.box, toBoard(e));
      if (onRh !== live.hoverResize) { live.hoverResize = onRh; renderer.invalidateActive(); }
      const bp = toBoard(e);
      const m = HOVER_MARGIN_PX / zoom(); // margem generosa: a alça aparece antes de entrar no objeto
      const hov = s.objects.filter((o) => {
        const b = bounds(o);
        return bp[0] >= b.x - m && bp[0] <= b.x + b.w + m && bp[1] >= b.y - m && bp[1] <= b.y + b.h + m;
      });
      const ids = hov.map((o) => o.id);
      if (ids.length !== live.hoverObjs.length || ids.some((id, i) => id !== live.hoverObjs[i])) { live.hoverObjs = ids; renderer.invalidateActive(); }
      const g = [...hov].reverse().find((o) => inBox(gripBox(o, zoom()), bp));
      if ((g?.id ?? null) !== live.hoverGrip) { live.hoverGrip = g?.id ?? null; renderer.invalidateActive(); }
      el.style.cursor = onRh || onLh ? 'nwse-resize' : spaceDown || g ? 'grab' : h && s.selection.includes(h.id) ? 'move' : '';
      return;
    }
    if (!moved && Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_PX) moved = true;

    if (mode === 'pan') {
      setViewport(panBy(store.getState().viewport, e.clientX - lastX, e.clientY - lastY));
      lastX = e.clientX; lastY = e.clientY;
    } else if (mode === 'marquee') {
      if (!moved) return;
      const p = toBoard(e);
      const x = Math.min(p[0], marqueeStart[0]), y = Math.min(p[1], marqueeStart[1]);
      const w = Math.abs(p[0] - marqueeStart[0]), h = Math.abs(p[1] - marqueeStart[1]);
      live.marquee = { x, y, w, h };
      const inside = store.getState().objects.filter((o) => { // só o que está inteiro dentro do retângulo
        const b = bounds(o);
        return b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h;
      }).map((o) => o.id);
      const next = [...new Set([...marqueeBase, ...inside])];
      const cur = store.getState().selection;
      if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) select(next);
      renderer.invalidateActive();
    } else if (mode === 'font' && fontInfo) {
      const f = fontInfo, p = toBoard(e);
      const fontPx = Math.min(FONT_PX_MAX, Math.max(FONT_PX_MIN, f.base * Math.max(0.1, 1 + (Math.hypot(p[0] - f.center[0], p[1] - f.center[1]) - f.d0) / Math.max(f.d0, 150 / zoom()))));
      preview(moveBase.map((o) => (o.id === f.id ? { ...o, fontPx } : o)));
    } else if (mode === 'resize' && resizeInfo) {
      const r = resizeInfo, p = toBoard(e);
      let sx = Math.max(0.1, (p[0] - r.anchor[0]) / r.w), sy = Math.max(0.1, (p[1] - r.anchor[1]) / r.h);
      if (!e.shiftKey) sx = sy = Math.max(sx, sy); // proporcional; Shift libera cada eixo
      preview(reconnect(moveBase.map((o) => (r.ids.has(o.id) ? scaleObject(o, r.anchor, sx, sy) : o)), r.ids));
    } else if (mode === 'move') {
      if (!moved) return;
      if (dupPending) { // Alt: as cópias só nascem quando o arrasto realmente começa
        const st = store.getState();
        const copies = cloneObjects(st.objects.filter((o) => st.selection.includes(o.id)));
        moveObjs = [...st.objects, ...copies];
        preview(moveObjs);
        select(copies.map((c) => c.id));
        dupPending = false;
      }
      const p = toBoard(e);
      live.drag = { ids: new Set(store.getState().selection), dx: p[0] - moveStart[0], dy: p[1] - moveStart[1] };
      renderer.invalidateStatic();
      renderer.invalidateActive();
    } else if (mode === 'draw') {
      pointerScreen = [e.clientX, e.clientY];
      if (hold) { adjustHold(toBoard(e)); return; }
      for (const ev of e.getCoalescedEvents?.() ?? [e]) addPoint(ev, live.points);
      live.predicted = [];
      for (const ev of e.getPredictedEvents?.() ?? []) addPoint(ev, live.predicted);
      if (Math.hypot(e.clientX - holdAnchor[0], e.clientY - holdAnchor[1]) > config.holdMovePx) {
        holdAnchor = [e.clientX, e.clientY];
        armHold();
      }
      renderer.invalidateActive();
    }
  });

  const end = (e: PointerEvent) => {
    clearTimeout(holdTimer);
    if (mode === 'draw') finishStroke(e);
    else if (mode === 'marquee') {
      if (!moved && hitAtDown) { // clique simples: alterna o objeto na seleção
        const id = hitAtDown.id;
        select(marqueeBase.includes(id) ? marqueeBase.filter((x) => x !== id) : [...marqueeBase, id]);
      }
      live.marquee = null;
    } else if (mode === 'font') {
      if (store.getState().objects !== moveBase) commitFrom(moveBase);
      fontInfo = null; live.fontSizing = false;
    } else if (mode === 'resize') {
      if (store.getState().objects !== moveBase) commitFrom(moveBase);
      resizeInfo = null; live.resizing = false;
    } else if (mode === 'move') {
      const d = live.drag;
      if (d && (d.dx || d.dy)) {
        preview(reconnect(moveObjs.map((o) => (d.ids.has(o.id) ? translate(o, [d.dx, d.dy]) : o)), d.ids));
        commitFrom(moveBase);
      } else if (store.getState().objects !== moveBase) commitFrom(moveBase);
      else if (editOnClick && !moved && hitAtDown) {
        if (hitAtDown.type === 'text') startEdit(hitAtDown);
        else startEditLabel(hitAtDown as Shape);
      }
      editOnClick = false;
      live.drag = null;
    }
    hold = null;
    live.shapePreview = null;
    live.active = false; live.points = []; live.predicted = [];
    mode = 'none';
    live.hoverGrip = null;
    renderer.invalidateActive();
  };
  attachHoverDraw(el, renderer);
  el.addEventListener('pointerleave', () => { if (live.hoverObjs.length) { live.hoverObjs = []; renderer.invalidateActive(); } });
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);

  // Trackpad: dois dedos = pan; pinça (ctrlKey) = zoom. Mouse: roda = pan; Cmd/Ctrl+roda = zoom.
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    let dx = e.deltaX * unit, dy = e.deltaY * unit;
    const v = store.getState().viewport;
    if (e.ctrlKey || e.metaKey) {
      setViewport(zoomAt(v, e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey && !e.metaKey ? 0.01 : 0.004))));
    } else {
      if (e.shiftKey && dx === 0) { dx = dy; dy = 0; }
      setViewport(panBy(v, -dx, -dy));
    }
  }, { passive: false });

  el.addEventListener('dblclick', (e) => {
    if (blocked()) return; // já entrou em edição pelo clique
    const p = toBoard(e);
    const objs = store.getState().objects;
    const h = pickAt(objs, p, tol());
    if (h?.type === 'text') { startEdit(h); return; }
    const closed = h && canLabel(h) ? h : closedContaining(objs, p);
    if (closed) startEditLabel(closed as Shape);
    else if (!h) startNewAt(p);
  });

  window.addEventListener('keydown', (e) => {
    if (blocked()) return;
    if (e.altKey && e.code === 'KeyA') { e.preventDefault(); setSetting('autoStraighten', !settings.getState().autoStraighten); return; }
    if (e.code === 'Enter') {
      e.preventDefault();
      const s = store.getState();
      const only = s.selection.length === 1 ? s.objects.find((o) => o.id === s.selection[0]) : undefined;
      if (only?.type === 'text') startEdit(only);
      else if (only && canLabel(only)) startEditLabel(only as Shape);
      return;
    }
    if (e.code === 'Space') { spaceDown = true; el.style.cursor = 'grab'; e.preventDefault(); }
    if ((e.code === 'Delete' || e.code === 'Backspace') && store.getState().selection.length) {
      e.preventDefault();
      eraseWithFade(store.getState().selection);
    }
    if (e.code === 'Escape') select([]);
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { spaceDown = false; el.style.cursor = ''; }
  });
}
