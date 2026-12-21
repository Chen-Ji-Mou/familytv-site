// 生成开放平台「移动应用图片」要用的两张 PNG（28x28 水印图、108x108 高清图）和一个同款矢量 logo。
// 无第三方依赖：PNG 用 zlib 手写，图形用 6x 超采样做抗锯齿。
// 用法：node make-icons.js [输出目录，默认脚本所在目录]
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const outDir = path.resolve(process.argv[2] || __dirname)

// ---------- PNG 编码 ----------
const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 位深
  ihdr[9] = 6 // RGBA
  const stride = width * 4 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0 // filter: none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ---------- 图形（归一化坐标，y 向下） ----------
// 一台电视，屏幕里是通话对方的人像：蓝色渐变圆角底 + 白色电视 + 深色屏幕 + 白色人像。
const SHAPE = {
  bgRadius: 0.22,
  frame: { x0: 0.17, y0: 0.22, x1: 0.83, y1: 0.70, r: 0.07 },
  screen: { x0: 0.235, y0: 0.285, x1: 0.765, y1: 0.635, r: 0.03 },
  head: { cx: 0.5, cy: 0.395, r: 0.075 },
  shoulders: { x0: 0.365, y0: 0.51, x1: 0.635, y1: 0.70, r: 0.075 },
  neck: { x0: 0.44, y0: 0.70, x1: 0.56, y1: 0.755, r: 0.01 },
  base: { x0: 0.33, y0: 0.75, x1: 0.67, y1: 0.80, r: 0.025 }
}

const COLOR = {
  bgTop: [74, 155, 255],
  bgBottom: [11, 83, 224],
  white: [255, 255, 255],
  screen: [10, 46, 110]
}

const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()

const inRoundRect = (u, v, s) => {
  if (u < s.x0 || u > s.x1 || v < s.y0 || v > s.y1) return false
  const cx = Math.min(Math.max(u, s.x0 + s.r), s.x1 - s.r)
  const cy = Math.min(Math.max(v, s.y0 + s.r), s.y1 - s.r)
  const dx = u - cx
  const dy = v - cy
  return dx * dx + dy * dy <= s.r * s.r
}

const inCircle = (u, v, c) => (u - c.cx) ** 2 + (v - c.cy) ** 2 <= c.r * c.r

const mix = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t)

function shade(u, v) {
  if (!inRoundRect(u, v, { x0: 0, y0: 0, x1: 1, y1: 1, r: SHAPE.bgRadius })) return [0, 0, 0, 0]
  let color = mix(COLOR.bgTop, COLOR.bgBottom, v)
  if (inRoundRect(u, v, SHAPE.neck) || inRoundRect(u, v, SHAPE.base)) color = COLOR.white
  if (inRoundRect(u, v, SHAPE.frame)) color = COLOR.white
  if (inRoundRect(u, v, SHAPE.screen)) {
    color = COLOR.screen
    // 人像被屏幕裁掉下半身，和 SVG 里的 clipPath 保持一致
    if (inCircle(u, v, SHAPE.head) || inRoundRect(u, v, SHAPE.shoulders)) color = COLOR.white
  }
  return [color[0], color[1], color[2], 255]
}

function render(size, ss = 6) {
  const out = Buffer.alloc(size * size * 4)
  const samples = ss * ss
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)
          r += c[0] * c[3]
          g += c[1] * c[3]
          b += c[2] * c[3]
          a += c[3]
        }
      }
      const i = (y * size + x) * 4
      if (a > 0) {
        out[i] = Math.round(r / a)
        out[i + 1] = Math.round(g / a)
        out[i + 2] = Math.round(b / a)
      }
      out[i + 3] = Math.round(a / samples)
    }
  }
  return out
}

function toSvg(size = 108) {
  const n = v => +(v * size).toFixed(2)
  const rect = (s, attrs) =>
    `<rect x="${n(s.x0)}" y="${n(s.y0)}" width="${n(s.x1 - s.x0)}" height="${n(s.y1 - s.y0)}" rx="${n(s.r)}" ${attrs}/>`
  const white = `fill="${hex(COLOR.white)}"`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="亲情通电视通话">`,
    '<defs>',
    `<linearGradient id="ftv-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hex(COLOR.bgTop)}"/><stop offset="1" stop-color="${hex(COLOR.bgBottom)}"/></linearGradient>`,
    `<clipPath id="ftv-screen">${rect(SHAPE.screen, '')}</clipPath>`,
    '</defs>',
    `<rect width="${size}" height="${size}" rx="${n(SHAPE.bgRadius)}" fill="url(#ftv-bg)"/>`,
    rect(SHAPE.neck, white),
    rect(SHAPE.base, white),
    rect(SHAPE.frame, white),
    rect(SHAPE.screen, `fill="${hex(COLOR.screen)}"`),
    `<circle cx="${n(SHAPE.head.cx)}" cy="${n(SHAPE.head.cy)}" r="${n(SHAPE.head.r)}" ${white}/>`,
    rect(SHAPE.shoulders, `${white} clip-path="url(#ftv-screen)"`),
    '</svg>'
  ].join('\n')
}

// ---------- 输出 ----------
for (const target of [{ file: 'family_tv_test_icon_108.png', size: 108 }, { file: 'family_tv_test_icon_28.png', size: 28 }]) {
  const png = encodePng(target.size, target.size, render(target.size))
  fs.writeFileSync(path.join(outDir, target.file), png)
  console.log(`${target.file}  ${target.size}x${target.size}  ${png.length} bytes`)
}

const svg = toSvg(108)
fs.writeFileSync(path.join(outDir, 'logo.svg'), svg + '\n')
console.log(`logo.svg  ${svg.length} bytes`)
