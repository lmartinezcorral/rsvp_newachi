import { describe, expect, it } from 'vitest';
import { parseText } from '../src/parsers';
import { autoColors, contrastRatio } from '../src/settings/contrast';
import { orpIndex, sentenceStart, tokenize, tokenMs } from '../src/reader/tokenizer';
import { advance } from '../src/reader/useClock';

describe('tokenizer', () => {
  it('U-06 ORP dentro de la palabra y ≈35%', () => {
    for (const w of ['a', 'sol', 'mundo', 'velocidad', 'electroencefalog']) {
      const i = orpIndex(w);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(w.length);
      expect(Math.abs(i - w.length * 0.35)).toBeLessThanOrEqual(1);
    }
    expect(orpIndex('«hola»,')).toBe(2); // ignora puntuación de borde
  });

  it('U-07 pausa de oración > cláusula > base', () => {
    const tokens = tokenize(parseText('Hola, mundo. ¿Cómo estás? casa', 'a.txt'));
    const f = Object.fromEntries(tokens.map((t) => [t.text, t.durationFactor]));
    expect(f['Hola,']).toBeGreaterThan(f['¿Cómo']);
    expect(f['mundo.']).toBeGreaterThan(f['Hola,']);
    expect(tokens.map((t) => t.endsSentence)).toEqual([false, true, false, true, true]);
  });

  it('fragmentos de 2 palabras y navegación por oraciones', () => {
    const doc = parseText('Uno dos tres. Cuatro cinco seis. Siete.', 'a.txt');
    expect(tokenize(doc, { chunkSize: 2 }).map((t) => t.text)).toEqual(['Uno dos', 'tres. Cuatro', 'cinco seis.', 'Siete.']);
    const t = tokenize(doc);
    expect(sentenceStart(t, 4, 1)).toBe(6);
    expect(sentenceStart(t, 5, -1)).toBe(3);
    expect(sentenceStart(t, 4, -1)).toBe(0); // recién empezada: salta a la anterior
    expect(sentenceStart(t, 3, -1)).toBe(0);
  });
});

describe('contraste', () => {
  it('U-08 fondo automático ≥ 7:1 y acento ≥ 4.5:1 para una batería de colores', () => {
    const colors = ['#808080', '#FF0000', '#FFFF00', '#000000', '#FFFFFF', '#00FF00', '#0000FF', '#FF00FF',
      '#00FFFF', '#777777', '#888888', '#FF8800', '#8800FF', '#336699', '#996633', '#E0E0E0', '#1A1A1A', '#7F7F00', '#C0392B', '#2ECC71'];
    for (const c of colors) {
      const r = autoColors(c);
      expect(contrastRatio(r.text, r.background), c).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(r.accent, r.background), c).toBeGreaterThanOrEqual(4.5);
    }
    expect(autoColors('#FFFFFF').textAdjusted).toBe(false);
    expect(autoColors('#808080').textAdjusted).toBe(true);
  });
});

describe('reloj', () => {
  it('sin deriva: cuadros de 16 ms suman exactamente la duración teórica', () => {
    const tokens = tokenize(parseText('Uno dos tres, cuatro. Cinco seis siete ocho nueve diez.', 'a.txt'));
    const total = tokens.reduce((s, t) => s + tokenMs(t, 300), 0);
    let state = { index: 0, acc: 0, done: false };
    let elapsed = 0;
    while (!state.done) { elapsed += 16; state = advance(tokens, state.index, state.acc + 16, 300); }
    expect(elapsed).toBeGreaterThanOrEqual(total);
    expect(elapsed - total).toBeLessThan(16);
  });

  it('cambiar la velocidad en vivo no reinicia la posición', () => {
    const tokens = tokenize(parseText('a b c d e f g h i j', 'a.txt'));
    const at300 = advance(tokens, 0, 1000, 300); // ~5 tokens cortos
    const at600 = advance(tokens, at300.index, 500, 600);
    expect(at600.index).toBeGreaterThan(at300.index);
    expect(at600.index - at300.index).toBeGreaterThanOrEqual(at300.index - 1);
  });
});
