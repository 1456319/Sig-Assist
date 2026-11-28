import { describe, expect, it } from 'vitest';
import { createOrdinarySigExpander } from '../src/lib/clinical/ordinarySigPreview';

const expand = createOrdinarySigExpander([['AA', 'LONG WORDS'], ['BB', 'OTHER WORDS']]);

describe('source-derived ordinary preview with synthetic dictionary rows', () => {
  it('expands whole case-insensitive code tokens once', () => {
    expect(expand('aa BB')).toBe('LONG WORDS OTHER WORDS');
    expect(createOrdinarySigExpander([['AA', 'BB'], ['BB', 'RECURSIVE']])('AA')).toBe('BB');
  });
  it('preserves leading and internal punctuation rather than expanding fragments', () => {
    expect(expand('(AA) AA&BB AA.BB AA/BB')).toBe('(AA) AA&BB AA.BB AA/BB');
  });
  it('expands a complete compound key if that exact key exists', () => {
    expect(createOrdinarySigExpander([['AA&BB', 'COMPOUND']])('aa&bb')).toBe('COMPOUND');
  });
  it('restores trailing ASCII punctuation in its original order', () => {
    expect(expand('AA.,;!? BB/')).toBe('LONG WORDS.,;!? OTHER WORDS/');
  });
  it('preserves the four ordinary whitespace delimiters exactly', () => {
    expect(expand(' AA\tBB\r\nAA  ')).toBe(' LONG WORDS\tOTHER WORDS\r\nLONG WORDS  ');
  });
  it('does not treat nonbreaking space as a code boundary', () => {
    expect(expand('AA\u00a0BB')).toBe('AA\u00a0BB');
  });
  it('does not strip Unicode punctuation absent from the vendor ASCII list', () => {
    expect(expand('AA—')).toBe('AA—');
  });
  it('keeps dotted literal forms and unknown token casing', () => {
    expect(expand('A.A. unknownWord')).toBe('A.A. unknownWord');
  });
  it('uses the first case-insensitive row and supports an explicit empty expansion', () => {
    const translate = createOrdinarySigExpander([['aa', 'FIRST'], ['AA', 'SECOND'], ['BB', '']]);
    expect(translate('AA BB.')).toBe('FIRST .');
  });
  it('does not strip a single punctuation character before lookup', () => {
    expect(createOrdinarySigExpander([['+', 'PLUS']])('+')).toBe('PLUS');
    expect(expand('')).toBe('');
  });
});
