import { recognize, type RecognizeOpts } from './decide';
import { prepare, toVecs } from './prepare';
import { polylineLength } from '../shapes/geometry';

/** Pontos de partida testados ao cortar o rabicho de aproximação (fração do caminho). */
const TRIMS = [0, 0.08, 0.16, 0.24, 0.32, 0.4];

/** Descarta os primeiros `frac` do traço (por comprimento), mantendo o formato x, y, pressão. */
function trimStart(points: number[], frac: number): number[] {
  if (frac === 0) return points;
  const v = toVecs(points);
  const cut = polylineLength(v) * frac;
  let acc = 0, i = 1;
  for (; i < v.length - 1; i++) {
    acc += Math.hypot(v[i]![0] - v[i - 1]![0], v[i]![1] - v[i - 1]![1]);
    if (acc >= cut) break;
  }
  return points.slice((i - 1) * 3);
}

export interface HoverHit { points: number[]; type: string; confidence: number }

/**
 * Melhor forma fechada num gesto do hover. O trajeto até o ponto onde se começou a desenhar
 * entra no mesmo gesto; por isso tenta também cortar o começo e fica com o melhor encaixe.
 * Retas nunca valem (mexer o mouse em linha reta é o estado normal).
 */
export function hoverRecognize(points: number[], opts: RecognizeOpts): HoverHit | null {
  let best: (HoverHit & { k: number }) | null = null;
  TRIMS.forEach((frac, k) => {
    const p = trimStart(points, frac);
    const r = recognize(p, 'release', opts);
    if (!r || r.type === 'line') return;
    if (!best || r.confidence > best.confidence + 0.02) best = { points: p, type: r.type, confidence: r.confidence, k };
  });
  return best;
}

/** Trecho a enviar à IA quando o local não decidiu: o corte que deixa o traço mais fechado. */
export function hoverAiPoints(points: number[], closedGap: number): number[] {
  const total = polylineLength(toVecs(points));
  let best = points, bestGap = Infinity;
  for (const frac of TRIMS) {
    const p = trimStart(points, frac);
    const s = prepare(p, closedGap);
    if (!s || s.length < 0.5 * total) continue;
    if (s.gap < bestGap - 0.02) { best = p; bestGap = s.gap; }
  }
  return best;
}
