// Source scans are CC0 from Poly Haven. The leaf and grass masks are
// generated at load time and used by both the color and shadow passes.
import asphalt from './assets/asphalt_02_Diffuse.jpg'
import rock from './assets/rock_face_03_Diffuse.jpg'
import normals from './assets/rock_face_03_nor_gl.jpg'
import dry from './assets/withered_grass_Diffuse.jpg'
import aerial from './assets/aerial_grass_rock_Diffuse.jpg'
import sky from './assets/evening_road_01_puresky.jpg'
import { random, cos, sin } from './mesh.js'

function sheet(w, h = w) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d', { willReadFrequently: true })
}
// A spray is centered on a real 3D branch tip. Its texture only contains
// leaflets and the fine stems within each cluster, never a second trunk.
function pigment(c, light) {
  return 'rgb(' + c.map((v) => Math.round(v * light)).join(',') + ')'
}
function leaf(g, x, y, a, l, w, color, light) {
  const dx = l * cos(a),
    dy = l * sin(a)
  const nx = w * sin(a),
    ny = -w * cos(a)
  g.fillStyle = pigment(color, light)
  g.beginPath()
  g.moveTo(x, y)
  g.quadraticCurveTo(x + 0.38 * dx + nx, y + 0.38 * dy + ny, x + dx, y + dy)
  g.quadraticCurveTo(x + 0.62 * dx - nx * 0.77, y + 0.62 * dy - ny * 0.77, x, y)
  g.fill()
}
function crown(seed, shrub = false) {
  const g = sheet(1024),
    r = random(seed)
  const palettes = shrub
    ? [
        [120, 145, 93],
        [144, 153, 96],
        [121, 148, 114],
      ]
    : [
        [122, 148, 75],
        [148, 157, 76],
        [100, 134, 74],
      ]
  // Irregular sprays of paired leaves around a few overlapping growing tips.
  const centers = []
  for (let i = 0; i < 19; i++) {
    const a = i * 2.4
    const s = i < 5 ? 140 * r() : 225 + 123 * r()
    centers.push([512 + s * cos(a), 510 + s * sin(a), a, 72 + r() * 61])
  }
  for (let layer = 0; layer < 3; layer++) {
    for (const [u, v, a, size] of centers) {
      const count = layer === 0 ? 14 : 8
      const c = palettes[Math.floor(r() * 3)]
      const light = (0.44 + 0.21 * layer + 0.23 * r()) * (1.14 - v * 0.00036)
      for (let j = 0; j < count; j++) {
        const q = a + r() * 6.283,
          len = size * (0.47 + 0.53 * r())
        const x = u + cos(q) * len * (layer === 0 ? 0.78 : 0.65),
          y = v + sin(q) * len * (layer === 0 ? 0.78 : 0.65)
        const phi = q + (r() - 0.5) * 1.75,
          dx = cos(phi),
          dy = sin(phi)
        const L = 25 + 24 * r()
        g.strokeStyle = pigment([99, 95, 51], light)
        g.lineWidth = 1.6
        g.beginPath()
        g.moveTo(x - dx * L, y - dy * L)
        g.quadraticCurveTo(x - dy * 8, y + dx * 8, x + dx * L, y + dy * L)
        g.stroke()
        for (let k = -5; k <= 5; k++) {
          const s = k / 5,
            dir = k % 2 ? 1 : -1
          const b = phi + dir * (0.65 + 0.52 * r()) - 0.27
          const l = (shrub ? 15 : 18) * (0.58 + 0.86 * r()) * (1 - 0.21 * s)
          leaf(
            g,
            x + s * dx * L - dy * (1 - s * s) * 4,
            y + s * dy * L + dx * (1 - s * s) * 4,
            b,
            l,
            l * (shrub ? 0.41 : 0.56),
            c,
            light * (0.74 + r() * 0.51),
          )
        }
      }
    }
  }
  return g.canvas
}
function grasses(flowers = false) {
  const g = sheet(1024),
    r = random(flowers ? 1091 : 5667)
  const stem = (x, y, u, v, b, w, col) => {
    g.fillStyle = col
    g.beginPath()
    g.moveTo(x - w, y)
    g.quadraticCurveTo(b - w, v + (y - v) * 0.38, u, v)
    g.quadraticCurveTo(b + w, v + (y - v) * 0.38, x + w, y)
    g.fill()
  }
  // The dark, wider blades at the base thin out into arching straw.
  for (let i = 0; i < (flowers ? 220 : 580); i++) {
    const root = 245 + r() * 534
    const base = 1 - (0.64 * Math.abs(root - 512)) / 302
    const h = (78 + (flowers ? 470 : 735) * r() ** 2.5) * base
    const x = root + ((root - 512) * 0.46 + (r() - 0.45) * 344) * (0.45 + (0.65 * h) / 745)
    const v = 1026 - h
    const col = flowers ? [117, 152, 78] : [223, 184, 109]
    const c = 0.59 + 0.49 * r() + 0.1 * base
    const grad = g.createLinearGradient(0, 1024, 0, v)
    grad.addColorStop(0, flowers ? '#435535' : '#71532d')
    grad.addColorStop(0.6, pigment(col, c * 0.86))
    grad.addColorStop(1, pigment(col, c * 1.12))
    stem(root, 1027, x, v, root + (x - root) * 0.24, 1.4 + r() * 5.2, grad)
  }
  // Individual seed heads and poppy petals give close silhouettes a finer edge.
  for (let i = 0; i < (flowers ? 20 : 94); i++) {
    const root = 235 + r() * 544
    const h = (400 + r() * 482) * (1 - (0.34 * Math.abs(root - 512)) / 294)
    const x = root + (root - 512) * 0.23 + (r() - 0.38) * 238,
      y = 1026 - h
    const a = Math.atan2(-h, (x - root) * 1.4)
    const light = 0.73 + 0.47 * r()
    const col = flowers ? [137, 161, 78] : [223, 193, 124]
    stem(root, 1025, x, y, root + (x - root) * 0.28, flowers ? 4.8 : 2.4, pigment(col, light))
    if (flowers) {
      for (let k = 0; k < 5; k++) {
        const f = k / 8
        leaf(g, x + (root - x) * f, y + f * h, a + (k % 2 ? 1 : -1) * 0.74, 50 + r() * 39, 13, col, light)
      }
      const white = i % 5 === 1
      const petals = white ? [245, 238, 199] : [254, 122 + 36 * r(), 24]
      const rad = white ? 17 : 25 + 17 * r()
      for (let j = 0; j < 5; j++) {
        const phi = j * 1.26
        g.fillStyle = pigment(petals, 0.78 + 0.34 * r())
        g.beginPath()
        g.ellipse(x + rad * 0.48 * cos(phi), y + rad * 0.34 * sin(phi), rad * 0.6, rad * 0.51, phi, 0, 6.283)
        g.fill()
      }
      g.fillStyle = '#ffce34'
      g.beginPath()
      g.arc(x, y, rad * 0.22, 0, 6.283)
      g.fill()
    } else {
      const len = 37 + r() * 84
      for (let j = 0; j < 14; j++) {
        const s = j / 14
        const dir = j % 2 ? 1 : -1
        leaf(
          g,
          x + s * len * cos(a),
          y + s * len * sin(a),
          a + dir * (0.47 - 0.27 * s),
          len * (0.275 - 0.1 * s),
          4.9 - 1.9 * s,
          col,
          light * (0.91 + 0.28 * r()),
        )
      }
    }
  }
  return g.canvas
}
export async function images(mobile = false) {
  const files = await Promise.all(
    [asphalt, rock, normals, dry, aerial, sky].map(async (src) => {
      const im = new Image()
      im.src = src
      await im.decode()
      return im
    }),
  )
  const panorama = files.pop()
  const tiles = [...files, crown(933), grasses(), crown(456, true), grasses(true)]
  if (mobile) {
    for (let i = 0; i < tiles.length; i++) {
      const g = sheet(512)
      g.drawImage(tiles[i], 0, 0, 512, 512)
      tiles[i] = g.canvas
    }
  }
  return { panorama, tiles }
}
export function gpuImages(d, { panorama, tiles }) {
  function texture(list, levels) {
    const { width, height } = list[0]
    let tex = d.createTexture({
      size: [width, height, list.length],
      format: 'rgba8unorm',
      mipLevelCount: levels,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    list.forEach((image, z) => {
      let prev = image
      for (let mip = 0; mip < levels; mip++) {
        const w = width >> mip,
          h = height >> mip,
          g = sheet(w, h)
        g.drawImage(prev, 0, 0, w, h)
        const bytes = g.getImageData(0, 0, w, h).data
        d.queue.writeTexture(
          { texture: tex, origin: [0, 0, z], mipLevel: mip },
          bytes,
          { bytesPerRow: w * 4 },
          [w, h],
        )
        prev = g.canvas
      }
    })
    return tex.createView()
  }
  return [
    texture(tiles, 1 + Math.log2(tiles[0].width)),
    d.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
    }),
    texture([panorama], 1),
  ]
}
export function glImages(gl, { panorama, tiles }, programs) {
  gl.activeTexture(gl.TEXTURE1)
  const array = gl.TEXTURE_2D_ARRAY
  gl.bindTexture(array, gl.createTexture())
  const size = tiles[0].width
  gl.texStorage3D(array, 1 + Math.log2(size), gl.RGBA8, size, size, tiles.length)
  tiles.forEach((img, i) =>
    gl.texSubImage3D(array, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, img),
  )
  gl.generateMipmap(array)
  gl.texParameteri(array, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, panorama)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  for (let p of programs) {
    gl.useProgram(p)
    gl.uniform1i(gl.getUniformLocation(p, 'tiles'), 1)
    gl.uniform1i(gl.getUniformLocation(p, 'skyMap'), 2)
  }
  gl.activeTexture(gl.TEXTURE0)
}
