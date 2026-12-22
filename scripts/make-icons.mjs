// Draws the app icons (a white flame on orange) without any image library.
import { writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

// A flame: a circle with a pointed tip above it.
const flame = (x, y, cx, cy, r, tip) => {
  if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return true
  if (y > cy || y < tip) return false
  return Math.abs(x - cx) <= r * Math.pow((y - tip) / (cy - tip), 0.8)
}

for (const size of [192, 512]) {
  const rows = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size
      let color = [168, 58, 40]
      if (flame(u, v, 0.5, 0.58, 0.22, 0.18)) color = [255, 255, 255]
      if (flame(u, v, 0.5, 0.66, 0.11, 0.46)) color = [255, 207, 51]
      rows.set(color, y * (size * 3 + 1) + 1 + x * 3)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2], 8)
  writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
  ]))
}
