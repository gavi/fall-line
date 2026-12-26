// Source scans are CC0 from Poly Haven. The branch and grass masks are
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
function crown(seed, shrub = false) {
  const g = sheet(1024),
    rng = random(seed)
  function twig(x, y, a, len, depth) {
    let u = x + sin(a) * len,
      v = y - cos(a) * len
    g.lineWidth = 0.9 + len * (shrub ? 0.042 : 0.034)
    g.strokeStyle = '#352a20'
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(u, v)
    g.stroke()
    if (depth) {
      for (let d of [-1, 1])
        twig(u, v, a + d * (0.15 + 0.68 * rng()), len * (0.55 + 0.28 * rng()), depth - 1)
      if (depth < 4 && rng() > 0.38) twig(u, v, a + rng() - 0.5, len * 0.77, depth - 1)
    } else {
      let light = Math.min(1, 0.14 + rng() * 0.46 + (880 - v) * 0.00051)
      const radius = 25 + 47 * rng()
      for (let j = 0; j < 43; j++) {
        let f = rng() * 6.283,
          r = radius * Math.sqrt(rng()),
          q = light * (0.44 + rng() * 0.66),
          size = 3.7 + rng() * 6.6
        g.fillStyle =
          'rgb(' +
          [Math.round(133 * q + 14), Math.round(140 * q + 11), Math.round(65 * q + 9)].join(',') +
          ')'
        g.beginPath()
        g.ellipse(u + sin(f) * r, v + cos(f) * r * 0.79, size, size * 0.44, f * 0.6, 0, 6.283)
        g.fill()
      }
    }
  }
  for (let i = 0; i < 6; i++) twig(516, 970, (i / 7 - 0.5) * (shrub ? 2.54 : 2.17), 168 + rng() * 67, 5)
  // A ragged, softly tapered boundary prevents hard cutoffs at the card edges.
  g.globalCompositeOperation = 'destination-in'
  let mask = g.createRadialGradient(512, 526, 308, 512, 526, 508)
  mask.addColorStop(0, 'white')
  mask.addColorStop(1, 'transparent')
  g.fillStyle = mask
  g.fillRect(0, 0, 1024, 1024)
  return g.canvas
}
function grasses() {
  const g = sheet(1024),
    rng = random(5667)
  for (let i = 0; i < 540; i++) {
    let x = 200 + 624 * rng(),
      u = x + (rng() - 0.5) * 365,
      h = (100 + 820 * rng() ** 2) * (1 - 0.6 * Math.abs((x - 512) / 350)),
      y = 1023 - h
    let c = 0.55 + rng() * 0.64,
      w = 2 + rng() * 7
    let grad = g.createLinearGradient(0, 1024, 0, y)
    grad.addColorStop(0, '#52402a')
    grad.addColorStop(1, 'rgb(' + [205 * c, 175 * c, 111 * c].map(Math.round).join(',') + ')')
    g.fillStyle = grad
    g.beginPath()
    g.moveTo(x - w, 1024)
    g.quadraticCurveTo(x - w, 1024 - h * 0.86, u, y)
    g.quadraticCurveTo(x + w, 1024 - h * 0.86, x + w, 1024)
    g.fill()
    if (h > 440 && rng() > 0.5) {
      g.save()
      g.translate(u, y)
      g.rotate(Math.atan2((u - x) * 2.2, h))
      for (let j = 0; j < 12; j++) {
        g.beginPath()
        g.ellipse(j % 2 ? 5 : -5, -j * 5, 3, 13, j % 2 ? 0.45 : -0.45, 0, 6.28)
        g.fill()
      }
      g.restore()
    }
  }
  return g.canvas
}
export async function images() {
  const files = await Promise.all(
    [asphalt, rock, normals, dry, aerial, sky].map(async (src) => {
      const im = new Image()
      im.src = src
      await im.decode()
      return im
    }),
  )
  const panorama = files.pop()
  return { panorama, tiles: [...files, crown(933), grasses(), crown(456, true)] }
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
    texture(tiles, 11),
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
  gl.texStorage3D(array, 11, gl.RGBA8, 1024, 1024, tiles.length)
  tiles.forEach((img, i) =>
    gl.texSubImage3D(array, 0, 0, 0, i, 1024, 1024, 1, gl.RGBA, gl.UNSIGNED_BYTE, img),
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
