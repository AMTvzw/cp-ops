import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { builtInTranslations, interpolate } from '../../src/i18n/translations.ts';

const { en, nl } = builtInTranslations;

const sources = async () => {
  const root = new URL('../../src/', import.meta.url);
  const files = (await fs.readdir(root, { recursive: true })).filter((f) => /\.tsx?$/.test(f) && !f.includes('i18n'));
  return Promise.all(files.map(async (file) => ({ file, text: await fs.readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8') })));
};

test('vertalingen', async (t) => {
  const files = await sources();

  await t.test('Engels en Nederlands hebben dezelfde teksten en dezelfde invulplekken', () => {
    const keys = (x: Record<string, string>) => Object.keys(x).filter((k) => !k.startsWith('literal:')).sort();
    assert.deepEqual(keys(en), keys(nl));
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of keys(en)) assert.deepEqual(holes(en[key]), holes(nl[key]), key);
  });

  await t.test('elke tekst die een scherm vraagt, bestaat', () => {
    const missing: string[] = [];
    for (const { file, text } of files) {
      // Elke tekst met een punt erin die met een bekend onderdeel begint, ook in keuzes zoals t(x ? 'a.b' : 'a.c').
      const known = new Set(Object.keys(en).map((key) => key.split('.')[0]));
      for (const [, key] of text.matchAll(/'([a-z]+(?:\.[A-Za-z0-9_]+)+)'/g)) {
        if (known.has(key.split('.')[0]) && !(key in en) && !(`${key}.one` in en)) missing.push(`${file}: ${key}`);
      }
      // t(`board.service.${x}`): er moet minstens één tekst met dat begin en einde zijn.
      for (const [, start, end] of text.matchAll(/t\(`([a-z]+\.[^`$]*)\$\{[^}]+\}([^`]*)`/g)) {
        if (!Object.keys(en).some((key) => key.startsWith(start) && key.endsWith(end))) missing.push(`${file}: ${start}…${end}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  await t.test('geen ongebruikte teksten', () => {
    const all = files.map(({ text }) => text).join('\n');
    const unused = Object.keys(en).filter((key) => !key.startsWith('literal:') && !all.includes(`'${key}'`) && !all.includes(`"${key}"`)
      && !all.includes(`\`${key.slice(0, key.lastIndexOf('.') + 1)}\${`) && !/\.(one|many)$/.test(key) && !/^board\.done\.service\./.test(key));
    assert.deepEqual(unused, []);
  });

  await t.test('invulplekken', () => {
    assert.equal(interpolate('{a} en {b}', { a: 1 }), '1 en {b}');
  });
});
