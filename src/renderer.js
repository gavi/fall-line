import { gpuFilm, glFilm } from './finish.js'
import { images, gpuImages, glImages } from './materials.js'
import { mat4 } from 'gl-matrix'
import { shift, mul, norm, cross, add, up, tan, max } from './mesh.js'
import { wgsl, glsl } from './shader.js'
import { phoneGraphics, Resolution } from './quality.js'
const sun = norm([0.426, 0.171, -0.904])
function uniforms(canvas, cam, gpu, shadowSize) {
  const { width: w, height: h } = canvas,
    aspect = w / h,
    ratio = tan(cam.fov / 2)
  let p = mat4.create(),
    v = mat4.create(),
    light = mat4.create(),
    params = new Float32Array(68)
  ;(gpu ? mat4.perspectiveZO : mat4.perspectiveNO)(p, cam.fov, aspect, 0.047, 5400)
  mat4.lookAt(v, cam.eye, add(cam.eye, cam.look), cam.up)
  mat4.multiply(v, p, v)
  let center = shift(cam.eye, cam.look, 13)
  ;(gpu ? mat4.orthoZO : mat4.orthoNO)(p, -28, 28, -28, 28, 0.2, 163)
  mat4.lookAt(light, shift(center, sun, 80), center, up)
  mat4.multiply(light, p, light)
  // Stabilize shadow texels in world space during pans and banking.
  for (const i of [12, 13]) light[i] = (Math.round(light[i] * shadowSize * 0.5) * 2) / shadowSize
  let R = norm(cross(cam.look, cam.up)),
    U = cross(R, cam.look)
  params.set(v)
  params.set(light, 16)
  params.set(cam.eye, 32)
  params[35] = cam.time
  params.set(mul(R, ratio * aspect), 36)
  params[39] = w
  params.set(mul(U, ratio), 40)
  params[43] = h
  params.set(cam.look, 44)
  params[47] = cam.speed ?? 0
  params.set(sun, 48)
  params.set(cam.board, 52)
  params.set(cam.palm, 56)
  params.set(cam.car || [1e4, 1e4, 1, 0], 60)
  if (cam.subject) params.set(cam.subject, 64)
  return params
}
function resize(canvas, resolution) {
  let x = innerWidth,
    y = innerHeight,
    k = resolution.scale(x, y, devicePixelRatio)
  let w = max(1, Math.round(x * k)),
    h = max(1, Math.round(y * k))
  if (w === canvas.width && h === canvas.height) return false
  canvas.width = w
  canvas.height = h
  return true
}
export async function renderer(canvas) {
  const mobile = phoneGraphics(window) || new URLSearchParams(location.search).has('mobile')
  const config = { mobile, resolution: new Resolution(mobile), shadowSize: mobile ? 1024 : 2048 }
  const maps = await images(mobile)
  if (navigator.gpu && !location.search.includes('gl2')) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (adapter) return await webGPU(canvas, await adapter.requestDevice(), maps, config)
    } catch (e) {
      console.error('WebGPU failed', e)
    }
  }
  // A canvas that acquired a WebGPU context cannot be re-used for WebGL.
  let alt = canvas.cloneNode()
  canvas.replaceWith(alt)
  return webGL(alt, maps, config)
}
async function webGPU(canvas, d, maps, { mobile, shadowSize, resolution }) {
  const ctx = canvas.getContext('webgpu'),
    format = navigator.gpu.getPreferredCanvasFormat()
  ctx.configure({ device: d, format, alphaMode: 'opaque' })
  d.addEventListener('uncapturederror', (e) => console.error(e.error.message))
  d.lost.then(() => {
    document.querySelector('#failure').hidden = false
  })
  const assets = gpuImages(d, maps)
  let module = d.createShaderModule({ code: wgsl(mobile) })
  if (module.getCompilationInfo) {
    let info = await module.getCompilationInfo()
    for (let msg of info.messages) if (msg.type === 'error') throw Error(msg.lineNum + ' ' + msg.message)
  }
  const buffers = [
    {
      arrayStride: 48,
      attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: i, format: 'float32x3', offset: i * 12 })),
    },
  ]
  const uniformsBuf = d.createBuffer({ size: 272, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const texture = (size, format, sampleCount = 1, usage = 0) =>
    d.createTexture({ size, format, sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT | usage })
  const shadow = texture(
    [shadowSize, shadowSize],
    'depth32float',
    1,
    GPUTextureUsage.TEXTURE_BINDING,
  ).createView()
  const sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear', compare: 'less-equal' })
  const builders = ['Shadow', '', 'Sky'].map((name, i) => {
    let desc = {
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' + name, buffers: i === 2 ? [] : buffers },
      depthStencil: {
        format: i ? 'depth24plus' : 'depth32float',
        depthWriteEnabled: i !== 2,
        depthCompare: i === 2 ? 'less-equal' : 'less',
      },
      multisample: { count: i && !mobile ? 4 : 1 },
    }
    if (!i) desc.fragment = { module, entryPoint: 'fsShadow', targets: [] }
    if (i)
      desc.fragment = {
        module,
        entryPoint: 'fs' + name,
        targets: [{ format: mobile ? format : 'rgba16float' }],
      }
    return d.createRenderPipelineAsync(desc)
  })
  let pipes = await Promise.all(builders)
  let groups = pipes.map((pipe, i) =>
    d.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [{ buffer: uniformsBuf }, shadow, sampler, ...assets]
        .map((resource, binding) => ({ binding, resource }))
        .filter(({ binding: b }) =>
          i === 0 ? [0, 3, 4].includes(b) : i === 2 ? [0, 4, 5].includes(b) : b < 5,
        ),
    }),
  )
  const film = mobile ? null : await gpuFilm(d, format, uniformsBuf)
  let color,
    depth,
    pending = 0
  return {
    // A slow GPU must not build up a backlog of obsolete input frames.
    get busy() {
      return pending >= 2
    },
    name: mobile ? 'WebGPU · Mobile' : 'WebGPU',
    mobile,
    resolution,
    upload(mesh, old) {
      let arr = mesh.array(),
        size = arr.byteLength
      if (!old || old.size < size) {
        old?.buf.destroy()
        const buf = d.createBuffer({
          size: Math.max(48, size),
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        })
        old = { buf, size }
      }
      d.queue.writeBuffer(old.buf, 0, arr)
      old.count = arr.length / 12
      return old
    },
    free(o) {
      o.buf.destroy()
    },
    draw(cam, world, near) {
      if (resize(canvas, resolution) || !depth) {
        color?.destroy()
        depth?.destroy()
        let size = [canvas.width, canvas.height]
        if (film) {
          film.resize(size)
          color = texture(size, 'rgba16float', 4)
        }
        depth = texture(size, 'depth24plus', mobile ? 1 : 4)
      }
      d.queue.writeBuffer(uniformsBuf, 0, uniforms(canvas, cam, true, shadowSize))
      const target = ctx.getCurrentTexture().createView()
      let cmd = d.createCommandEncoder()
      for (let i = 0; i < 2; i++) {
        let pass = cmd.beginRenderPass({
          colorAttachments: i
            ? [
                {
                  view: mobile ? target : color.createView(),
                  resolveTarget: film?.view,
                  clearValue: [0, 0, 0, 1],
                  loadOp: 'clear',
                  storeOp: mobile ? 'store' : 'discard',
                },
              ]
            : [],
          depthStencilAttachment: {
            view: i ? depth.createView() : shadow,
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: i ? 'discard' : 'store',
          },
        })
        pass.setPipeline(pipes[i])
        pass.setBindGroup(0, groups[i])
        for (let o of i ? world : near) {
          pass.setVertexBuffer(0, o.buf)
          pass.draw(o.count)
        }
        if (i) {
          pass.setPipeline(pipes[2])
          pass.setBindGroup(0, groups[2])
          pass.draw(3)
        }
        pass.end()
      }
      film?.run(cmd, target)
      d.queue.submit([cmd.finish()])
      if (mobile && d.queue.onSubmittedWorkDone) {
        pending++
        const done = () => {
          pending--
        }
        d.queue.onSubmittedWorkDone().then(done, done)
      }
    },
  }
}
function webGL(canvas, maps, { mobile, shadowSize, resolution }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
  if (!gl) throw Error('No graphics context')
  let programs = glsl(mobile).map((sources) => {
    let p = gl.createProgram()
    sources.forEach((text, i) => {
      let s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)
      gl.shaderSource(s, text)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(p, s)
    })
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Scene'), 0)
    return p
  })
  glImages(gl, maps, programs)
  let buf = gl.createBuffer()
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buf)
  const film = mobile ? null : glFilm(gl)
  const tex = gl.createTexture(),
    t = gl.TEXTURE_2D
  gl.bindTexture(t, tex)
  gl.texStorage2D(t, 1, gl.DEPTH_COMPONENT24, shadowSize, shadowSize)
  gl.texParameteri(t, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(t, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(t, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  let fb = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, t, tex, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  return {
    name: mobile ? 'WebGL 2 · Mobile' : 'WebGL 2',
    mobile,
    resolution,
    upload(mesh, old) {
      let data = mesh.array(),
        buf = old?.buf || gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      return { buf, count: data.length / 12 }
    },
    free(o) {
      gl.deleteBuffer(o.buf)
    },
    draw(cam, world, near) {
      resize(canvas, resolution)
      gl.bindBuffer(gl.UNIFORM_BUFFER, buf)
      gl.bufferData(gl.UNIFORM_BUFFER, uniforms(canvas, cam, false, shadowSize), gl.DYNAMIC_DRAW)
      for (let i = 0; i < 2; i++) {
        gl.useProgram(programs[i])
        if (i && film) film.begin(canvas.width, canvas.height)
        else gl.bindFramebuffer(gl.FRAMEBUFFER, i ? null : fb)
        gl.bindTexture(t, i ? tex : null)
        gl.viewport(0, 0, i ? canvas.width : shadowSize, i ? canvas.height : shadowSize)
        gl.clear(gl.DEPTH_BUFFER_BIT | (i ? gl.COLOR_BUFFER_BIT : 0))
        for (let o of i ? world : near) {
          gl.bindBuffer(gl.ARRAY_BUFFER, o.buf)
          for (let j = 0; j < 4; j++) {
            gl.enableVertexAttribArray(j)
            gl.vertexAttribPointer(j, 3, gl.FLOAT, false, 48, 12 * j)
          }
          gl.drawArrays(gl.TRIANGLES, 0, o.count)
        }
      }
      for (let j = 0; j < 4; j++) gl.disableVertexAttribArray(j)
      gl.useProgram(programs[2])
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      film?.end(canvas.width, canvas.height, cam.speed)
    },
  }
}
