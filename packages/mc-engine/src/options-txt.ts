/**
 * options.txt yönetimi.
 * Kullanıcının mevcut ayarları korunur; YALNIZCA `resourcePacks` satırı güncellenir.
 * Diğer satırların sırası, yorumlar ve bilinmeyen anahtarlar aynen korunur.
 */

export function parseOptions(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of content.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    map.set(line.slice(0, idx), line.slice(idx + 1));
  }
  return map;
}

export function parsePackList(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string');
  } catch {
    return [];
  }
}

/**
 * Kaynak paketini listeye ekler (zaten varsa sürüm etiketi güncellenir).
 * Sürüm etiketi "file/<ad>.zip" biçiminde tutulur (Minecraft 1.16+).
 */
export function upsertPack(packs: string[], fileName: string, enabled = true): string[] {
  const id = `file/${fileName}`;
  const without = packs.filter((p) => p.replace(/\/$/, '') !== id);
  return enabled ? [...without, id] : without;
}

/** options.txt içeriğini koruyarak resourcePacks satırını günceller. */
export function updateOptionsResourcePacks(content: string, packs: string[]): string {
  const line = `resourcePacks:${JSON.stringify(packs)}`;
  const lines = content.length ? content.split(/\r?\n/) : [];
  let replaced = false;
  const out = lines.map((l) => {
    if (l.startsWith('resourcePacks:')) {
      replaced = true;
      return line;
    }
    return l;
  });
  if (!replaced) out.push(line);
  // Sondaki boş satırları koru, yeni satır ekleme.
  const text = out.join('\n');
  return text.endsWith('\n') ? text : `${text}\n`;
}

/** Sunucuya özel paketi "sunucu paketi" olarak işaretlemek için kullanılabilir. */
export function updateOptionsKey(content: string, key: string, value: string): string {
  const pattern = new RegExp(`^${key}:.*$`, 'm');
  if (pattern.test(content)) return content.replace(pattern, `${key}:${value}`);
  return updateOptionsResourcePacks(`${content}${key}:${value}\n`, parsePackList(parseOptions(content).get('resourcePacks')));
}
