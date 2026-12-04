import { expect, test } from 'vitest';
import { rng } from './synthetic';

function circleStroke(seed: number, o: { wob: number; over: number; spiral: number; tail: number; n?: number }) {
  const r = rng(seed);
  const R = 90, cx = 300, cy = 300;
  const a0 = r() * Math.PI * 2;
  const sweep = Math.PI * 2 + (o.over * Math.PI) / 180 * (r() * 0.5 + 0.5);
  const h = [1, 2, 3].map(() => ({ a: (r() - 0.5) * 2 * o.wob, p: r() * 6.28 }));
  const n = o.n ?? 60;
  const pts: number[] = [];
  const first = [] as number[];
  for (let i = 0; i <= n; i++) {
    const u = i / n, ang = a0 + u * sweep;
    const rad = R * (1 + o.spiral * u + h.reduce((s, k, j) => s + k.a * Math.sin((j + 1) * ang + k.p), 0));
    first.push(cx + rad * Math.cos(ang), cy + rad * Math.sin(ang), 0.5);
  }
  if (o.tail > 0) {
    const d = r() * 6.28, sx = first[0]!, sy = first[1]!;
    for (let i = 8; i >= 1; i--) pts.push(sx + Math.cos(d) * o.tail * (i / 8), sy + Math.sin(d) * o.tail * (i / 8), 0.5);
  }
  return [...pts, ...first];
}

import { hoverRecognize } from './hover';

function wander(kind: string, seed: number): number[] {
  const r = rng(seed); const out: number[] = [];
  const N = 70;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    let x = 0, y = 0;
    if (kind === 'reta') { x = u * 300; y = u * 80 + (r() - 0.5) * 6; }
    else if (kind === 'arco') { const a = u * 2.6; x = 150 * Math.cos(a) + 150; y = 150 * Math.sin(a); }
    else if (kind === 'S') { x = u * 300; y = 60 * Math.sin(u * 6.28); }
    else if (kind === 'zigzag') { x = u * 300; y = (Math.floor(u * 6) % 2 ? 1 : -1) * 50 * (1 - 2 * ((u * 6) % 1)); }
    else if (kind === 'oito') { const a = u * 6.28; x = 100 * Math.sin(a); y = 60 * Math.sin(2 * a); }
    else if (kind === 'passeio') { const a = u * 3 + r(); x = 200 * u + 60 * Math.sin(a * 2); y = 100 * Math.cos(a * 1.3) + r() * 20; }
    out.push(300 + x, 300 + y, 0.5);
  }
  return out;
}


const OPTS = { threshold: 0.65, closedGap: 0.25 };
const rate = (gen: (seed: number) => number[], n = 60) => {
  let c = 0, ell = 0;
  for (let sd = 1; sd <= n; sd++) { const h = hoverRecognize(gen(sd), OPTS); if (h) c++; if (h?.type === 'ellipse') ell++; }
  return { any: c / n, ell: ell / n };
};

test('hover: círculos irregulares, com sobra, espiral e rabicho de aproximação são reconhecidos', () => {
  expect(rate((s) => circleStroke(s, { wob: 0.04, over: 20, spiral: 0, tail: 0 })).ell).toBeGreaterThanOrEqual(0.95);
  expect(rate((s) => circleStroke(s, { wob: 0.08, over: 40, spiral: 0, tail: 0 })).ell).toBeGreaterThanOrEqual(0.95);
  expect(rate((s) => circleStroke(s, { wob: 0.06, over: 60, spiral: 0.12, tail: 0 })).ell).toBeGreaterThanOrEqual(0.95);
  expect(rate((s) => circleStroke(s, { wob: 0.06, over: 30, spiral: 0, tail: 60 })).ell).toBeGreaterThanOrEqual(0.95);
  expect(rate((s) => circleStroke(s, { wob: 0.08, over: 50, spiral: 0.08, tail: 50 })).ell).toBeGreaterThanOrEqual(0.95);
});

test('hover: retas, arcos, S e zigue-zague nunca viram forma', () => {
  for (const k of ['reta', 'arco', 'S', 'zigzag']) expect(rate((s) => wander(k, s), 30).any, k).toBe(0);
});
