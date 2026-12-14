import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsv } from '../domain/csv';

describe('CSV formula injection protection', () => {
  it('prefixes risky text cells', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1')).toBe("'+1");
    expect(escapeCsvCell('-1')).toBe("'-1");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
  });
  it('does not alter numeric cells', () => {
    expect(escapeCsvCell(-1)).toBe('-1');
    expect(escapeCsvCell(0)).toBe('0');
  });
  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvCell('A,B')).toBe('"A,B"');
    expect(escapeCsvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
  });
  it('builds an Excel-friendly document with a BOM and CRLF', () => {
    const csv = toCsv(['Name', 'Score'], [['=evil', 10]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=evil,10");
    expect(csv).toContain('\r\n');
  });
});
