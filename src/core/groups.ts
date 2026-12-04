import { commit, store } from './store';
import { rid } from './ids';
import type { WhiteboardObject } from './types';

/** Seleção com todos os integrantes dos grupos tocados (clicar num objeto de um grupo seleciona o grupo). */
export function expandGroups(objects: WhiteboardObject[], ids: string[]): string[] {
  const groups = new Set(objects.filter((o) => ids.includes(o.id) && o.groupId).map((o) => o.groupId!));
  if (!groups.size) return ids;
  const out = new Set(ids);
  for (const o of objects) if (o.groupId && groups.has(o.groupId)) out.add(o.id);
  return [...out];
}

/** Soma ou tira um objeto (e o grupo dele) da seleção. */
export function toggleInSelection(objects: WhiteboardObject[], selection: string[], id: string): string[] {
  const members = expandGroups(objects, [id]);
  return selection.includes(id) ? selection.filter((x) => !members.includes(x)) : [...new Set([...selection, ...members])];
}

const selectedObjects = () => {
  const s = store.getState();
  return s.objects.filter((o) => s.selection.includes(o.id));
};

export const canGroup = (sel: WhiteboardObject[]) => sel.length > 1 && !(sel[0]!.groupId && sel.every((o) => o.groupId === sel[0]!.groupId));
export const canUngroup = (sel: WhiteboardObject[]) => sel.some((o) => o.groupId);

/** Junta a seleção em um grupo (um grupo anterior dos objetos é desfeito: sem grupos aninhados). */
export function groupSelected() {
  const s = store.getState();
  if (!canGroup(selectedObjects())) return;
  const groupId = rid(), sel = new Set(s.selection);
  commit(s.objects.map((o) => (sel.has(o.id) ? { ...o, groupId } : o)));
}

export function ungroupSelected() {
  const s = store.getState();
  if (!canUngroup(selectedObjects())) return;
  const sel = new Set(s.selection);
  commit(s.objects.map((o) => {
    if (!sel.has(o.id) || !o.groupId) return o;
    const { groupId: _g, ...rest } = o;
    return rest as WhiteboardObject;
  }));
}
