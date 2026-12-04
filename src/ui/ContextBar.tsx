import { useSyncExternalStore } from 'preact/compat';
import { useRef } from 'preact/hooks';
import { alignObjects, type AlignKind } from '../core/align';
import { duplicate } from '../core/clipboard';
import { canGroup, canUngroup, groupSelected, ungroupSelected } from '../core/groups';
import { commit, removeObjects, store, updateSelected } from '../core/store';
import type { ColorToken, Fill, Line, WhiteboardObject } from '../core/types';
import { t, type Key } from '../i18n';
import { settings } from '../settings/settings';
import { applyEditColor, isEditing } from '../input/text-capture';
import { GroupIcon, UngroupIcon, Align, AlignBottom, AlignCenterX, AlignCenterY, AlignLeft, AlignRight, AlignTop, Arrow, ArrowBoth, Copy, DistributeX, DistributeY, FillHachure, FillNone, FillSolid, Minus, Trash } from './icons';

const COLORS: ColorToken[] = ['ink', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'];
const CLOSED = new Set(['rectangle', 'diamond', 'ellipse', 'triangle']);
const FILLS: [Fill, () => preact.JSX.Element][] = [['none', FillNone], ['solid', FillSolid], ['hachure', FillHachure]];
const ARROWS: [Line['arrowhead'], () => preact.JSX.Element][] = [['none', Minus], ['end', Arrow], ['both', ArrowBoth]];

const ALIGNS: [AlignKind, () => preact.JSX.Element][] = [
  ['left', AlignLeft], ['centerX', AlignCenterX], ['right', AlignRight],
  ['top', AlignTop], ['centerY', AlignCenterY], ['bottom', AlignBottom],
  ['distributeX', DistributeX], ['distributeY', DistributeY],
];

/** Menu suspenso de alinhamento (popover nativo), só com 2+ objetos selecionados. */
function AlignMenu({ count }: { count: number }) {
  const pop = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const place = () => {
    const b = btn.current!.getBoundingClientRect(), p = pop.current!;
    p.style.left = `${Math.max(8, Math.min(window.innerWidth - 228, b.left + b.width / 2 - 110))}px`;
    p.style.top = `${b.bottom + 10}px`;
  };
  const run = (k: AlignKind) => () => {
    pop.current?.hidePopover();
    const s = store.getState();
    const next = alignObjects(s.objects, s.selection, k);
    if (next !== s.objects) commit(next);
  };
  return (
    <>
      <button ref={btn} class="btn" title={t('align')} aria-label={t('align')} onClick={() => { place(); pop.current?.togglePopover(); }}><Align /></button>
      <div ref={pop} popover="auto" class="menu align-menu">
        {ALIGNS.map(([k, Icon]) => (
          <button disabled={k.startsWith('distribute') && count < 3} onClick={run(k)}><Icon /><span>{t(`align.${k}` as Key)}</span></button>
        ))}
      </div>
    </>
  );
}

/** Durante a edição do texto, o botão não pode roubar o foco do campo (senão a edição termina). */
export const keepFocus = (e: MouseEvent) => { if (isEditing()) e.preventDefault(); };

/** Cor do objeto inteiro: o texto acompanha, então as cores por trecho são descartadas. */
function recolor(o: WhiteboardObject, color: ColorToken): WhiteboardObject {
  const { spans: _s, ...rest } = o as WhiteboardObject & { spans?: unknown };
  const label = (rest as { label?: { text: string } }).label;
  return { ...rest, color, ...(label ? { label: { text: label.text } } : {}) } as WhiteboardObject;
}

/** Barra que aparece quando há seleção: cor, preenchimento, seta, duplicar, apagar. */
export function ContextBar() {
  const selection = useSyncExternalStore(store.subscribe, () => store.getState().selection);
  const objects = useSyncExternalStore(store.subscribe, () => store.getState().objects);
  useSyncExternalStore(settings.subscribe, () => settings.getState().language); // re-renderiza ao trocar o idioma
  if (!selection.length) return null;

  const sel = objects.filter((o) => selection.includes(o.id));
  const hasClosed = sel.some((o) => CLOSED.has(o.type));
  const hasLine = sel.some((o) => o.type === 'line');
  const set = (f: (o: WhiteboardObject) => WhiteboardObject) => updateSelected(f);

  return (
    <div class="ctxbar" role="toolbar">
      {COLORS.map((c) => (
        <button class="btn" title={t(`color.${c}` as Key)} onMouseDown={keepFocus} onClick={() => applyEditColor(c) || set((o) => recolor(o, c))}>
          <span class="swatch" style={{ background: `var(--draw-${c})` }} />
        </button>
      ))}
      {hasClosed && <span class="sep" />}
      {hasClosed && FILLS.map(([f, Icon]) => (
        <button class="btn" title={t(`fill.${f}` as Key)} onClick={() => set((o) => (CLOSED.has(o.type) ? ({ ...o, fill: f } as WhiteboardObject) : o))}><Icon /></button>
      ))}
      {hasLine && <span class="sep" />}
      {hasLine && ARROWS.map(([a, Icon]) => (
        <button class="btn" title={t(`arrow.${a}` as Key)} onClick={() => set((o) => (o.type === 'line' ? { ...o, arrowhead: a } : o))}><Icon /></button>
      ))}
      {selection.length > 1 && <AlignMenu count={selection.length} />}
      {canGroup(sel) && <button class="btn" title={t('group')} aria-label={t('group')} onClick={groupSelected}><GroupIcon /></button>}
      {canUngroup(sel) && <button class="btn" title={t('ungroup')} aria-label={t('ungroup')} onClick={ungroupSelected}><UngroupIcon /></button>}
      <span class="sep" />
      <button class="btn" title={t('duplicate')} onClick={duplicate}><Copy /></button>
      <button class="btn" title={t('delete')} onClick={() => removeObjects(selection)}><Trash /></button>
    </div>
  );
}
