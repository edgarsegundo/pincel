import { beforeEach, expect, test, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { store, undo } = await import('./store');
const { expandGroups, toggleInSelection, groupSelected, ungroupSelected } = await import('./groups');
const { cloneObjects } = await import('./clipboard');
const o = (id: string, groupId?: string) => ({ id, type: 'freehand' as const, color: 'ink' as const, size: 'm' as const, seed: 1, createdAt: 0, points: [0, 0, 1], ...(groupId ? { groupId } : {}) });

beforeEach(() => store.setState({ objects: [o('a'), o('b'), o('c')], past: [], future: [], selection: [] }));

test('agrupar e desagrupar são desfazíveis', () => {
  store.setState({ selection: ['a', 'b'] });
  groupSelected();
  const g = store.getState().objects.map((x) => x.groupId);
  expect(g[0]).toBeTruthy(); expect(g[0]).toBe(g[1]); expect(g[2]).toBeUndefined();
  ungroupSelected();
  expect(store.getState().objects.every((x) => !x.groupId)).toBe(true);
  undo();
  expect(store.getState().objects[0]!.groupId).toBe(g[0]);
});

test('clicar num integrante seleciona o grupo; alternar tira o grupo todo', () => {
  const objs = [o('a', 'G'), o('b', 'G'), o('c')];
  expect(expandGroups(objs, ['a']).sort()).toEqual(['a', 'b']);
  expect(toggleInSelection(objs, ['a', 'b', 'c'], 'b')).toEqual(['c']);
  expect(toggleInSelection(objs, ['c'], 'a').sort()).toEqual(['a', 'b', 'c']);
});

test('cópias de um grupo formam um grupo novo', () => {
  const copies = cloneObjects([o('a', 'G'), o('b', 'G'), o('c')]);
  expect(copies[0]!.groupId).toBeTruthy();
  expect(copies[0]!.groupId).toBe(copies[1]!.groupId);
  expect(copies[0]!.groupId).not.toBe('G');
  expect(copies[2]!.groupId).toBeUndefined();
});
