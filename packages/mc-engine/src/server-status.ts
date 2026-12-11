/**
 * Minecraft Server List Ping (SLP) — gerçek TCP handshake ile durum sorgusu.
 * Sunucunun online/offline durumu, oyuncu sayısı, sürüm ve gecikme bilgisini verir.
 * Electron/HTTP bağımlılığı yoktur.
 */
import { resolveSrv } from 'node:dns/promises';
import { connect, type Socket } from 'node:net';

export interface ServerStatus {
  online: boolean;
  /** Sorgu yapılan gerçek adres (SRV çözümü sonrası değişebilir). */
  address: string;
  port: number;
  latencyMs: number | null;
  players: { online: number; max: number } | null;
  version: string | null;
  motd: string | null;
  /** SRV kaydı kullanıldı mı. */
  srv: boolean;
  error?: string;
}

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function encodeString(text: string): Buffer {
  const body = Buffer.from(text, 'utf8');
  return Buffer.concat([encodeVarInt(body.length), body]);
}

function packet(payload: Buffer): Buffer {
  return Buffer.concat([encodeVarInt(payload.length), payload]);
}

function handshake(host: string, port: number, protocol: number): Buffer {
  const body = Buffer.concat([
    encodeVarInt(0x00), // packet id
    encodeVarInt(protocol),
    encodeString(host),
    Buffer.from([(port >> 8) & 0xff, port & 0xff]),
    encodeVarInt(0x01), // next state: status
  ]);
  return packet(body);
}

interface Cursor {
  buffer: Buffer;
  offset: number;
}

function readVarInt(cursor: Cursor): number {
  let value = 0;
  let position = 0;
  while (true) {
    if (cursor.offset >= cursor.buffer.length) throw new Error('Paket beklenenden kısa');
    const byte = cursor.buffer[cursor.offset++]!;
    value |= (byte & 0x7f) << position;
    if ((byte & 0x80) === 0) break;
    position += 7;
    if (position > 35) throw new Error('VarInt taşması');
  }
  return value >>> 0;
}

function readString(cursor: Cursor): string {
  const length = readVarInt(cursor);
  const slice = cursor.buffer.subarray(cursor.offset, cursor.offset + length);
  cursor.offset += length;
  return slice.toString('utf8');
}

function cleanMotd(description: unknown): string {
  if (typeof description === 'string') return description;
  if (description && typeof description === 'object') {
    const obj = description as { text?: string; extra?: unknown[] };
    let text = obj.text ?? '';
    if (Array.isArray(obj.extra)) {
      for (const part of obj.extra) text += cleanMotd(part);
    }
    return text;
  }
  return '';
}

/** Önce SRV kaydı aranır; yoksa doğrudan host:port kullanılır. */
async function resolveTarget(host: string, port: number): Promise<{ host: string; port: number; srv: boolean }> {
  try {
    const records = await resolveSrv(`_minecraft._tcp.${host}`);
    const best = records.sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0];
    if (best) return { host: best.name.replace(/\.$/, ''), port: best.port, srv: true };
  } catch {
    /* SRV yok */
  }
  return { host, port, srv: false };
}

function readSocket(socket: Socket, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Sunucu zamanında yanıt vermedi'));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      const data = Buffer.concat(chunks);
      const cursor: Cursor = { buffer: data, offset: 0 };
      try {
        const length = readVarInt(cursor);
        // Tam paket geldi mi?
        if (data.length >= cursor.offset + length) {
          cleanup();
          resolve(data.subarray(cursor.offset, cursor.offset + length));
        }
      } catch {
        /* daha fazla veri bekle */
      }
    };

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
    };

    socket.on('data', onData);
    socket.on('error', onError);
  });
}

/**
 * Sunucuya SLP sorgusu yapar. Hata durumunda `online:false` döner (throw etmez).
 */
export async function pingServer(
  host: string,
  port = 25565,
  options: { timeoutMs?: number; protocol?: number } = {},
): Promise<ServerStatus> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const protocol = options.protocol ?? 767; // 1.21.x; çoğu sunucu sürümden bağımsız yanıt verir
  const target = await resolveTarget(host, port);
  const startedAt = Date.now();

  return new Promise<ServerStatus>((resolve) => {
    const socket = connect({ host: target.host, port: target.port });
    const base: ServerStatus = {
      online: false,
      address: target.host,
      port: target.port,
      latencyMs: null,
      players: null,
      version: null,
      motd: null,
      srv: target.srv,
    };

    const finish = (status: ServerStatus) => {
      socket.destroy();
      resolve(status);
    };

    socket.setTimeout(timeoutMs, () => finish({ ...base, error: 'Bağlantı zaman aşımı' }));
    socket.on('error', (err) => finish({ ...base, error: err.message }));

    socket.on('connect', async () => {
      try {
        socket.write(handshake(target.host, target.port, protocol));
        socket.write(packet(Buffer.from([0x00])));
        const payload = await readSocket(socket, timeoutMs);
        const cursor: Cursor = { buffer: payload, offset: 0 };
        readVarInt(cursor); // packet id
        const json = JSON.parse(readString(cursor)) as {
          version?: { name?: string };
          players?: { online?: number; max?: number };
          description?: unknown;
        };
        finish({
          ...base,
          online: true,
          latencyMs: Date.now() - startedAt,
          players: json.players
            ? { online: json.players.online ?? 0, max: json.players.max ?? 0 }
            : null,
          version: json.version?.name ?? null,
          motd: cleanMotd(json.description),
        });
      } catch (err) {
        finish({ ...base, error: (err as Error).message });
      }
    });
  });
}
