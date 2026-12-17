export const u16be = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1]

export const u32be = (b: Uint8Array, o: number): number =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0

export const u32le = (b: Uint8Array, o: number): number =>
  ((b[o + 3] << 24) | (b[o + 2] << 16) | (b[o + 1] << 8) | b[o]) >>> 0

/** ASCII (latin1) string of `len` bytes at `o`, clamped to the buffer. */
export const ascii = (b: Uint8Array, o: number, len: number): string => {
  let s = ''
  const end = Math.min(b.length, o + len)
  for (let i = o; i < end; i++) s += String.fromCharCode(b[i])
  return s
}
