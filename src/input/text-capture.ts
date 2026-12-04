import { addObject, commit, store } from '../core/store';
import { rid } from '../core/ids';
import { TEXT_PX, textPx, type ColorToken, type Span, type Shape, type Text, type Vec2, type WhiteboardObject } from '../core/types';
import { canLabel, closedContaining, labelBoxOf } from '../shapes';
import { live } from '../render/renderer';
import { LINE_HEIGHT, textFont } from '../shapes/text';
import { screenToBoard } from '../viewport/viewport';
import { adjustSpans, clipSpans, runsOf, setSpanColor } from '../shapes/spans';

/**
 * Um <textarea> sempre focado captura o teclado quando não há edição. No primeiro
 * `input`/`compositionstart` ele vira o editor visível, já com o caractere digitado
 * (acentos, teclas mortas e IME funcionam desde o primeiro caractere).
 */
interface Session { existing: Text | null; labelOf: Shape | null; x: number; y: number; color: Text['color']; size: Text['size'] }

let ta: HTMLTextAreaElement;
let mirror: HTMLDivElement; // espelho colorido por trás do campo (o texto do campo fica transparente)
let spans: Span[] = []; // cores por trecho do texto em edição
let prevText = '';
let session: Session | null = null;
let last: Vec2 | null = null; // última posição do ponteiro, em pixels de tela
let renderer: { invalidateStatic(): void };

/** Devolve o foco ao campo de captura (ex.: depois de fechar um painel). */
export const refocusCapture = () => ta?.focus({ preventScroll: true });

export const isEditing = () => session !== null;
/** Teclado pertence a outra coisa (edição de texto ou painel aberto). */
export const blocked = () => session !== null || !!document.querySelector('dialog[open]');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function renderMirror() {
  if (!session) { mirror.style.display = 'none'; return; }
  const cs = getComputedStyle(ta), text = ta.value;
  Object.assign(mirror.style, {
    display: 'block', left: ta.style.left, top: ta.style.top, width: ta.style.width, height: ta.style.height,
    fontSize: ta.style.fontSize, textAlign: ta.style.textAlign, whiteSpace: cs.whiteSpace, color: `var(--draw-${session.color})`,
  });
  mirror.innerHTML = runsOf(spans, 0, text.length)
    .map((r) => `<span style="color:${r.color ? `var(--draw-${r.color})` : 'inherit'}">${esc(text.slice(r.a, r.b))}</span>`)
    .join('') + '\u200b';
}

/** Mantém os trechos coloridos alinhados ao texto depois de uma edição. */
function syncSpans() {
  if (!session) return;
  spans = adjustSpans(spans, prevText, ta.value);
  prevText = ta.value;
}

/** Cor num trecho do texto em edição: a seleção (ou o texto todo, se nada estiver selecionado). Devolve false fora da edição. */
export function applyEditColor(c: ColorToken): boolean {
  if (!session) return false;
  let s = ta.selectionStart, e = ta.selectionEnd;
  if (s === e) { s = 0; e = ta.value.length; }
  const base = (session.existing ?? session.labelOf)?.color ?? session.color;
  spans = setSpanColor(spans, s, e, c, base);
  renderMirror();
  return true;
}

function layout() {
  layoutField();
  renderMirror();
}

function layoutField() {
  if (!session) return;
  const { viewport: v } = store.getState();
  const obj = session.existing ?? session.labelOf;
  const px = (obj ? textPx(obj) : TEXT_PX[session.size]) * v.zoom;
  ta.style.left = `${session.x * v.zoom + v.x}px`;
  ta.style.top = `${session.y * v.zoom + v.y}px`;
  ta.style.fontSize = `${px}px`;
  ta.style.color = 'transparent'; // quem mostra o texto é o espelho colorido
  ta.style.height = '1px';
  if (session.labelOf) { // rótulo: centralizado na área da forma, quebrando linha na largura dela
    const box = labelBoxOf(session.labelOf);
    ta.style.textAlign = 'center';
    ta.style.whiteSpace = 'pre-wrap';
    ta.style.left = `${box.x * v.zoom + v.x}px`;
    ta.style.width = `${box.w * v.zoom}px`;
    const h = Math.max(ta.scrollHeight, px * LINE_HEIGHT);
    ta.style.height = `${h}px`;
    ta.style.top = `${(box.y + box.h / 2) * v.zoom + v.y - h / 2}px`;
    return;
  }
  ta.style.width = '1px';
  ta.style.width = `${ta.scrollWidth + 6}px`;
  ta.style.height = `${Math.max(ta.scrollHeight, px * LINE_HEIGHT)}px`;
}

function begin(s: Session, value?: string) {
  session = s;
  spans = (s.existing?.spans ?? (s.labelOf as { label?: { spans?: Span[] } } | null)?.label?.spans ?? []).map((x) => ({ ...x }));
  prevText = s.existing?.text ?? (s.labelOf as { label?: { text: string } } | null)?.label?.text ?? '';
  if (value !== undefined) ta.value = value;
  syncSpans();
  live.editingId = s.existing?.id ?? null;
  live.editingLabelId = s.labelOf?.id ?? null;
  ta.setAttribute('wrap', s.labelOf ? 'soft' : 'off');
  ta.classList.add('editing');
  layout();
  ta.focus({ preventScroll: true });
  if (s.existing || s.labelOf) ta.setSelectionRange(ta.value.length, ta.value.length);
  renderer.invalidateStatic();
}

function finish() {
  const s = session;
  if (!s) return;
  session = null;
  const value = ta.value.replace(/\s+$/, '');
  const sp = clipSpans(spans, value.length), spKey = JSON.stringify(sp);
  if (s.labelOf) {
    const id = s.labelOf.id;
    const cur = store.getState().objects.find((o) => o.id === id) as (Shape & { label?: { text: string; spans?: Span[] } }) | undefined;
    if (cur && ((cur.label?.text ?? '') !== value || JSON.stringify(cur.label?.spans ?? []) !== spKey)) {
      const next = { ...cur, label: value ? { text: value, ...(sp.length ? { spans: sp } : {}) } : undefined };
      if (!value) delete next.label;
      commit(store.getState().objects.map((o) => (o.id === id ? (next as WhiteboardObject) : o)));
    }
  } else if (s.existing) {
    const id = s.existing.id;
    if (!value) commit(store.getState().objects.filter((o) => o.id !== id));
    else if (value !== s.existing.text || JSON.stringify(s.existing.spans ?? []) !== spKey) {
      commit(store.getState().objects.map((o) => {
        if (o.id !== id) return o;
        const { spans: _old, ...rest } = o as Text;
        return { ...rest, text: value, ...(sp.length ? { spans: sp } : {}) } as Text;
      }));
    }
  } else if (value) {
    addObject({ id: rid(), type: 'text', color: s.color, size: s.size, seed: 0, createdAt: Date.now(), x: s.x, y: s.y, text: value, ...(sp.length ? { spans: sp } : {}) });
  }
  live.editingId = null;
  live.editingLabelId = null;
  spans = []; prevText = '';
  renderMirror();
  renderer.invalidateStatic();
  // Recria o campo: o navegador guarda o histórico interno de desfazer de cada <textarea>
  // (com os nós dos textos já digitados), o que vazaria memória a cada texto escrito.
  const old = ta;
  mount();
  old.remove();
  settleFocus();
}

const defaultPoint = (): Vec2 => {
  const { viewport: v } = store.getState();
  const [sx, sy] = last ?? [window.innerWidth / 2, window.innerHeight / 2];
  return screenToBoard(v, sx, sy);
};

export function startNewAt(p: Vec2) {
  const { color, size } = store.getState();
  begin({ existing: null, labelOf: null, x: p[0], y: p[1] - (TEXT_PX[size] * LINE_HEIGHT) / 2, color, size }, '');
}

export function startEdit(o: Text) {
  begin({ existing: o, labelOf: null, x: o.x, y: o.y, color: o.color, size: o.size }, o.text);
}

export function startEditLabel(o: Shape) {
  const text = (o as { label?: { text: string } }).label?.text ?? '';
  begin({ existing: null, labelOf: o, x: 0, y: 0, color: o.color, size: o.size }, text);
}

function startFromTyping() {
  if (session) return;
  const p = defaultPoint();
  const st = store.getState();
  const one = st.selection.length === 1 ? st.objects.find((o) => o.id === st.selection[0]) : undefined;
  const target = one && canLabel(one) ? one : closedContaining(st.objects, p);
  if (target) { // digitar sobre uma forma fechada (ou com ela selecionada) cria o rótulo dela
    const text = (target as { label?: { text: string } }).label?.text;
    begin({ existing: null, labelOf: target as Shape, x: 0, y: 0, color: target.color, size: target.size }, text ? text + ta.value : undefined);
    return;
  }
  const { color, size } = st;
  begin({ existing: null, labelOf: null, x: p[0], y: p[1] - (TEXT_PX[size] * LINE_HEIGHT) / 2, color, size });
}

/** Devolve o foco ao campo de captura, a menos que outro controle (painel, input) o esteja usando. */
function settleFocus() {
  setTimeout(() => {
    const a = document.activeElement;
    const other = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement;
    if (!session && !other && !document.querySelector('dialog[open]')) ta.focus({ preventScroll: true });
  }, 0);
}

function mount() {
  const el = document.createElement('textarea');
  el.className = 'capture';
  el.setAttribute('wrap', 'off');
  el.setAttribute('aria-label', 'Texto');
  el.spellcheck = false;
  el.addEventListener('compositionstart', startFromTyping);
  el.addEventListener('input', () => { startFromTyping(); syncSpans(); layout(); });
  el.addEventListener('keydown', (e) => {
    if (session && e.code === 'Escape') { e.preventDefault(); finish(); }
    if (!session && e.code === 'Enter') e.preventDefault();
  });
  el.addEventListener('blur', () => {
    if (el !== ta) return; // campo já substituído
    finish();
    settleFocus();
  });
  document.body.appendChild(el);
  ta = el;
  mirror ??= Object.assign(document.createElement('div'), { className: 'capture-mirror' });
  if (!mirror.isConnected) document.body.appendChild(mirror);
}

export function initTextCapture(r: { invalidateStatic(): void }) {
  renderer = r;
  mount();
  window.addEventListener('pointermove', (e) => { last = [e.clientX, e.clientY]; }, { passive: true });
  store.subscribe((s, prev) => { if (s.viewport !== prev.viewport) layout(); });
  ta.focus({ preventScroll: true });
}
