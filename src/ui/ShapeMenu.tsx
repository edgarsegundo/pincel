import { useSyncExternalStore } from 'preact/compat';
import { t, type Key } from '../i18n';
import { SHAPE_KEYS, shapeMenu, startPlacing, type ShapeKind } from '../input/shape-menu';
import { Circle, Diamond, Square, Triangle } from './icons';

const ITEMS: [ShapeKind, () => preact.JSX.Element][] = [['ellipse', Circle], ['rectangle', Square], ['triangle', Triangle], ['diamond', Diamond]];
const letter = (k: ShapeKind) => Object.entries(SHAPE_KEYS).find(([, v]) => v === k)![0].slice(3);
const W = 300, H = 92;

/** Menu de formas que abre com Tab, junto do ponteiro. */
export function ShapeMenu() {
  const at = useSyncExternalStore(shapeMenu.subscribe, () => shapeMenu.getState().at);
  if (!at) return null;
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, at[0] - W / 2));
  const top = Math.max(8, Math.min(window.innerHeight - H - 8, at[1] - H / 2));
  return (
    <div class="shape-menu" role="menu" style={{ left, top, width: W }}>
      {ITEMS.map(([k, Icon]) => (
        <button role="menuitem" class="shape-item" title={t(`shape.${k}` as Key)} onClick={() => startPlacing(k)}>
          <Icon />
          <span>{t(`shape.${k}` as Key)}</span>
          <kbd>{letter(k)}</kbd>
        </button>
      ))}
    </div>
  );
}
