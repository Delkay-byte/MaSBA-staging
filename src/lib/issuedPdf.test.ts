import { describe, expect, it } from 'vitest';
import { buildImagePdf, sha256HexBytes } from './issuedPdf';

describe('issued PDF artifact builder', () => {
  it('builds a valid multi-page PDF with A4 page boxes and embedded JPEG streams', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildImagePdf([
      { widthPx: 1588, heightPx: 2246, widthPt: 595.28, heightPt: 841.89, jpeg },
      { widthPx: 2246, heightPx: 1588, widthPt: 841.89, heightPt: 595.28, jpeg },
    ]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(text).toContain('/MediaBox [0 0 841.89 595.28]');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('%%EOF');
    const offsets = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets.length).toBeGreaterThan(5);
    for (const offset of offsets) expect(text.slice(offset, offset + 7)).toMatch(/^\d+ 0 obj/);
  });

  it('computes SHA-256 hex for exact PDF bytes', async () => {
    const bytes = new TextEncoder().encode('synthetic-pdf-bytes');
    const digest = await sha256HexBytes(bytes);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).toBe(await sha256HexBytes(new TextEncoder().encode('synthetic-pdf-bytes')));
    expect(digest).not.toBe(await sha256HexBytes(new TextEncoder().encode('synthetic-pdf-bytez')));
  });
});
