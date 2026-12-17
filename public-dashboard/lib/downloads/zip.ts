/** A minimal ZIP writer: stored entries, UTF-8 names, no compression. Enough for a few small text files. */
export interface ZipEntry { name: string; content: string }

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zip(entries: ZipEntry[], at: Date): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date = ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const files = entries.map((entry) => {
    const name = encoder.encode(entry.name), data = encoder.encode(entry.content);
    return { name, data, crc: crc32(data) };
  });
  const size = files.reduce((sum, file) => sum + 30 + 46 + 2 * file.name.length + file.data.length, 22);
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  let position = 0;
  const u16 = (value: number) => { view.setUint16(position, value, true); position += 2; };
  const u32 = (value: number) => { view.setUint32(position, value, true); position += 4; };
  const bytes = (value: Uint8Array) => { out.set(value, position); position += value.length; };
  // Shared by the local header and the central directory: version, UTF-8 flag, stored, time, date, crc, sizes, name length, no extra.
  const common = (file: (typeof files)[number]) => { u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(file.crc); u32(file.data.length); u32(file.data.length); u16(file.name.length); u16(0); };
  const offsets = files.map((file) => { const start = position; u32(0x04034b50); common(file); bytes(file.name); bytes(file.data); return start; });
  const directory = position;
  files.forEach((file, i) => { u32(0x02014b50); u16(20); common(file); u16(0); u16(0); u16(0); u32(0); u32(offsets[i]); bytes(file.name); });
  const length = position - directory;
  u32(0x06054b50); u16(0); u16(0); u16(files.length); u16(files.length); u32(length); u32(directory); u16(0);
  return out;
}
