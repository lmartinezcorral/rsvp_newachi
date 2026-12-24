// RTF básico: quita palabras de control y grupos que no son texto (fuentes, colores, imágenes).
import { inferStructure } from './structure';
import { makeDocument, type Block, type ParsedDocument } from './types';

const SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|headerl|headerr|footerl|footerr|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|themedata|colorschememapping|datastore|latentstyles|pgdsctbl|mmathPr|fldinst)$/;
const cp1252 = new TextDecoder('windows-1252');

export function rtfToText(rtf: string): string {
  let out = '';
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1; // caracteres de respaldo tras \uN
  let pendingSkip = 0;
  for (let i = 0; i < rtf.length; i++) {
    const ch = rtf[i];
    if (ch === '{') { stack.push({ skip, uc }); continue; }
    if (ch === '}') { ({ skip, uc } = stack.pop() ?? { skip: false, uc: 1 }); continue; }
    if (ch === '\\') {
      const next = rtf[i + 1];
      if (next === '\\' || next === '{' || next === '}') { if (!skip) out += next; i++; continue; }
      if (next === "'") {
        const byte = parseInt(rtf.slice(i + 2, i + 4), 16);
        if (pendingSkip > 0) pendingSkip--;
        else if (!skip && !Number.isNaN(byte)) out += cp1252.decode(new Uint8Array([byte]));
        i += 3; continue;
      }
      if (next === '*') { skip = true; i++; continue; }
      if (next === '~') { if (!skip) out += ' '; i++; continue; }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i + 1, i + 40));
      if (!m) { i++; continue; }
      i += m[0].length;
      const [word, num] = [m[1], m[2]];
      if (SKIP.test(word)) skip = true;
      else if (skip) continue;
      else if (word === 'par' || word === 'sect' || word === 'page') out += '\n\n';
      else if (word === 'line') out += '\n';
      else if (word === 'tab') out += ' ';
      else if (word === 'uc') uc = Number(num ?? 1);
      else if (word === 'u') { const c = Number(num); out += String.fromCharCode(c < 0 ? c + 65536 : c); pendingSkip = uc; }
      continue;
    }
    if (ch === '\r' || ch === '\n') continue;
    if (pendingSkip > 0) { pendingSkip--; continue; }
    if (!skip) out += ch;
  }
  return out;
}

export function parseRtf(text: string, fileName: string): ParsedDocument {
  const blocks: Block[] = rtfToText(text).split(/\n{2,}/).map((t) => ({ kind: 'paragraph', text: t }));
  return makeDocument(inferStructure(blocks), fileName, 'rtf');
}
