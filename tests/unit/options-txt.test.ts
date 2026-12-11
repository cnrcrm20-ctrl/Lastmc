import { describe, expect, it } from 'vitest';
import { parseOptions, parsePackList, updateOptionsResourcePacks, upsertPack } from '@lastmc/mc-engine';

describe('options.txt entegrasyonu', () => {
  const sample = ['version:3465', 'renderDistance:12', 'guiScale:2', 'resourcePacks:["vanilla"]', ''].join('\n');

  it('mevcut ayarları korur, yalnızca resourcePacks satırını değiştirir', () => {
    const packs = upsertPack(parsePackList(parseOptions(sample).get('resourcePacks')), 'genspvp.zip');
    const updated = updateOptionsResourcePacks(sample, packs);

    expect(updated).toContain('version:3465');
    expect(updated).toContain('renderDistance:12');
    expect(updated).toContain('guiScale:2');
    expect(updated).toContain('resourcePacks:["vanilla","file/genspvp.zip"]');
  });

  it('aynı paketi iki kez eklemez', () => {
    let content = updateOptionsResourcePacks('resourcePacks:[]\n', upsertPack([], 'pack.zip'));
    content = updateOptionsResourcePacks(content, upsertPack(parsePackList(parseOptions(content).get('resourcePacks')), 'pack.zip'));
    const list = parsePackList(parseOptions(content).get('resourcePacks'));
    expect(list.filter((p) => p === 'file/pack.zip')).toHaveLength(1);
  });

  it('bozuk resourcePacks değerini güvenle sıfırlar', () => {
    expect(parsePackList('bozuk{json')).toEqual([]);
    const updated = updateOptionsResourcePacks('resourcePacks:bozuk{json\n', upsertPack([], 'x.zip'));
    expect(parsePackList(parseOptions(updated).get('resourcePacks'))).toEqual(['file/x.zip']);
  });

  it('resourcePacks satırı yoksa ekler', () => {
    const updated = updateOptionsResourcePacks('guiScale:2\n', ['file/a.zip']);
    expect(updated).toContain('guiScale:2');
    expect(updated).toContain('resourcePacks:["file/a.zip"]');
  });
});
