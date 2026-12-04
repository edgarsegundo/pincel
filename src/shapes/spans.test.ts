import { describe, expect, it } from 'vitest';
import { adjustSpans, setSpanColor } from './spans';

describe('spans', () => {
  it('pinta um trecho e limpa ao voltar para a cor base', () => {
    const a = setSpanColor([], 2, 5, 'red', 'ink');
    expect(a).toEqual([{ s: 2, e: 5, color: 'red' }]);
    expect(setSpanColor(a, 3, 4, 'blue', 'ink')).toEqual([{ s: 2, e: 3, color: 'red' }, { s: 3, e: 4, color: 'blue' }, { s: 4, e: 5, color: 'red' }]);
    expect(setSpanColor(a, 0, 10, 'ink', 'ink')).toEqual([]);
  });
  it('acompanha edições', () => {
    const a = [{ s: 2, e: 5, color: 'red' as const }];
    expect(adjustSpans(a, 'abcdefg', 'XXabcdefg')).toEqual([{ s: 4, e: 7, color: 'red' }]); // inserção antes
    expect(adjustSpans(a, 'abcdefg', 'abcdZZefg')).toEqual([{ s: 2, e: 7, color: 'red' }]); // dentro herda
    expect(adjustSpans(a, 'abcdefg', 'abcdefgZ')).toEqual(a); // depois
    expect(adjustSpans(a, 'abcdefg', 'abg')).toEqual([]); // trecho apagado
  });
});
