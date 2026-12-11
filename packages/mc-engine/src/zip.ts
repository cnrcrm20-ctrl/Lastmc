/**
 * Minimal ZIP okuyucu (native bağımlılık yok).
 * Natives jar'ları ve kaynak paketi zip'lerini açmak için kullanılır.
 */
import { inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
  localHeaderOffset: number;
}

export class ZipArchive {
  private constructor(
    private readonly buffer: Buffer,
    readonly entries: ZipEntry[],
    private readonly baseOffset: number,
  ) {}

  static open(buffer: Buffer): ZipArchive {
    // End of Central Directory: imza 0x06054b50, sondan geriye doğru aranır.
    let eocd = -1;
    const minPos = Math.max(0, buffer.length - 66_000);
    for (let i = buffer.length - 22; i >= minPos; i--) {
      if (buffer.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('ZIP: merkezi dizin bulunamadı');

    const count = buffer.readUInt16LE(eocd + 10);
    const cdSize = buffer.readUInt32LE(eocd + 12);
    const cdOffset = buffer.readUInt32LE(eocd + 16);

    // Zip64 / birleşik arşiv desteği: cdOffset geçersizse ofset kaydırılır.
    const base = cdOffset + cdSize <= buffer.length ? 0 : buffer.length - cdSize - (buffer.length - cdOffset - cdSize);
    const entries: ZipEntry[] = [];
    let pointer = cdOffset + base;

    for (let i = 0; i < count; i++) {
      if (buffer.readUInt32LE(pointer) !== 0x02014b50) break;
      const method = buffer.readUInt16LE(pointer + 10);
      const compressedSize = buffer.readUInt32LE(pointer + 20);
      const uncompressedSize = buffer.readUInt32LE(pointer + 24);
      const nameLen = buffer.readUInt16LE(pointer + 28);
      const extraLen = buffer.readUInt16LE(pointer + 30);
      const commentLen = buffer.readUInt16LE(pointer + 32);
      const localHeaderOffset = buffer.readUInt32LE(pointer + 42);
      const name = buffer.subarray(pointer + 46, pointer + 46 + nameLen).toString('utf8');
      entries.push({ name, compressedSize, uncompressedSize, method, localHeaderOffset });
      pointer += 46 + nameLen + extraLen + commentLen;
    }

    return new ZipArchive(buffer, entries, base);
  }

  read(entry: ZipEntry): Buffer {
    const offset = entry.localHeaderOffset + this.baseOffset;
    if (this.buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error('ZIP: yerel başlık geçersiz');
    const nameLen = this.buffer.readUInt16LE(offset + 26);
    const extraLen = this.buffer.readUInt16LE(offset + 28);
    const dataStart = offset + 30 + nameLen + extraLen;
    const data = this.buffer.subarray(dataStart, dataStart + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return inflateRawSync(data);
    throw new Error(`ZIP: desteklenmeyen sıkıştırma yöntemi ${entry.method}`);
  }
}
