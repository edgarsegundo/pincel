import { expect, test, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { alignObjects } = await import('./align');
const rect = (id: string, x: number, y: number, w: number, h: number) => ({ id, type: 'rectangle' as const, color: 'ink' as const, size: 'm' as const, seed: 1, createdAt: 0, x, y, w, h });
const xs = (o: any[]) => o.map((r) => r.x);

test('alinha à esquerda, centro e direita', () => {
  const objs = [rect('a', 0, 0, 100, 50), rect('b', 200, 100, 50, 50)];
  expect(xs(alignObjects(objs, ['a', 'b'], 'left'))).toEqual([0, 0]);
  expect(xs(alignObjects(objs, ['a', 'b'], 'right'))).toEqual([150, 200]);
  expect(xs(alignObjects(objs, ['a', 'b'], 'centerX'))).toEqual([75, 100]);
});

test('alinha no topo, meio e base', () => {
  const objs = [rect('a', 0, 0, 10, 100), rect('b', 50, 200, 10, 40)];
  expect(alignObjects(objs, ['a', 'b'], 'top').map((o: any) => o.y)).toEqual([0, 0]);
  expect(alignObjects(objs, ['a', 'b'], 'bottom').map((o: any) => o.y)).toEqual([140, 200]);
  expect(alignObjects(objs, ['a', 'b'], 'centerY').map((o: any) => o.y)).toEqual([70, 100]);
});

test('distribui com espaços iguais e mantém as pontas', () => {
  const objs = [rect('a', 0, 0, 20, 20), rect('b', 30, 0, 20, 20), rect('c', 200, 0, 20, 20)];
  const out = alignObjects(objs, ['a', 'b', 'c'], 'distributeX') as any[];
  expect(out.map((o) => o.x)).toEqual([0, 100, 200]);
});

test('ignora seleção pequena demais e objetos fora da seleção', () => {
  const objs = [rect('a', 0, 0, 10, 10), rect('b', 50, 0, 10, 10), rect('c', 90, 0, 10, 10)];
  expect(alignObjects(objs, ['a'], 'left')).toBe(objs);
  expect(alignObjects(objs, ['a', 'b'], 'distributeX')).toBe(objs);
  expect((alignObjects(objs, ['a', 'b'], 'right') as any[])[2].x).toBe(90);
});
