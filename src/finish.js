// Expose the camera movement at the periphery, protecting the rider and road ahead.
// Both backends use a resolved color image for the lens pass.
const filter = `
  vec2 xy=uv-vec2(.5,.53);
  float radius=smoothstep(.215,.61,length(xy*vec2(1.15,.83)));
  float amount=min(1.,speed*.044)*radius;
  vec2 vel=xy*(.062*amount);
  vec3 raw=sampleFilm(uv);
  vec3 col=raw;
  col+=sampleFilm(uv+vel*.11);
  col+=sampleFilm(uv-vel*.11);
  col+=sampleFilm(uv+vel*.23);
  col+=sampleFilm(uv-vel*.23);
  col+=sampleFilm(uv+vel*.36);
  col+=sampleFilm(uv-vel*.36);
  col+=sampleFilm(uv+vel*.49);
  col+=sampleFilm(uv-vel*.49);
  col/=9.;
  vec2 stepUV=vec2(8.)/size;
  vec3 bloom=sampleFilm(uv+stepUV*vec2(1.,.3));
  bloom+=sampleFilm(uv+stepUV*vec2(-1.,-.3));
  bloom+=sampleFilm(uv+stepUV*vec2(.3,-1.));
  bloom+=sampleFilm(uv+stepUV*vec2(-.3,1.));
  bloom+=sampleFilm(uv+stepUV*vec2(2.1,-2.1));
  bloom+=sampleFilm(uv-stepUV*vec2(2.1,-2.1));
  bloom+=sampleFilm(uv+stepUV*vec2(2.1,2.1));
  bloom+=sampleFilm(uv-stepUV*vec2(2.1,2.1));
  bloom*=.125;
  col+=vec3(.34,.29,.248)*max(vec3(0.),bloom-vec3(.645));
  float lum=dot(col,vec3(.24,.64,.12));
  col=mix(vec3(lum),col,1.10);
  col=(col-vec3(.425))*1.12+vec3(.437);
  col+=vec3(.012,.014,.023)*(1.-smoothstep(.0,.34,lum));
  col*=vec3(1.014,1.,.987);
  float grain=fract(52.982*fract(dot(px,vec2(.0671,.00583))))-.5;
  col+=vec3(grain*.022);
`
// The half-float image holds scene-linear radiance and log distance. Use
// quarter-resolution highlights for light scattering through the branches.
export async function gpuFilm(d, format, uniforms) {
  const hdr = 'rgba16float'
  const code = `
 struct Scene {
  view:mat4x4f,light:mat4x4f,cam:vec4f,R:vec4f,U:vec4f,F:vec4f,sun:vec4f
 }
 @group(0) @binding(0) var<uniform> scene:Scene;
 @group(0) @binding(1) var source:texture_2d<f32>;
 @group(0) @binding(2) var tap:sampler;
 @group(0) @binding(3) var halo:texture_2d<f32>;
 fn readAt(q:vec2f)->vec4f{return textureSampleLevel(source,tap,q,0.);}
 fn glowAt(q:vec2f)->vec4f{return textureSampleLevel(halo,tap,q,0.);}
 @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
   return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);
 }
 fn sunUV()->vec2f{
   let s=scene.sun.xyz;
   let a=scene.view*vec4f(s,0.);
   return .5+vec2f(.5,-.5)*a.xy/max(.01,a.w);
 }
 @fragment fn extract(@builtin(position) point:vec4f)->@location(0) vec4f{
   let size=vec2f(scene.R.w,scene.U.w);
   let q=point.xy/ceil(size*.25);
   let k=vec2f(1.)/size;
   let kk=vec2f(k.x,-k.y);
   let color=(readAt(q+k)+readAt(q-k)+readAt(q+kk)+readAt(q-kk))*.25;
   let glow=max(vec3f(0.),color.rgb-vec3f(.52));
   let sky=smoothstep(9.,13.9,color.a)*smoothstep(.34,.97,color.r);
   return vec4f(min(glow,vec3f(8.)),sky);
 }
 @fragment fn scatter(@builtin(position) point:vec4f)->@location(0) vec4f{
   let size=ceil(vec2f(scene.R.w,scene.U.w)*.25);
   let q=point.xy/size;
   var blur=readAt(q).rgb*.2;
   for(var i=0;i<12;i++){
    let a=f32(i)*2.4;
    let r=1.4+f32(i)*.86;
    blur+=readAt(q+vec2f(cos(a),sin(a))*r/size).rgb*(.8/12.);
   }
   let s=sunUV();
   let delta=s-q;
   let d=length(delta*vec2f(size.x/size.y,1.));
   var beam=0.;
   if(d<.68 && all(s>vec2f(-.1)) && all(s<vec2f(1.1))){
    let jitter=fract(52.982*fract(dot(point.xy,vec2f(.0671,.00583))));
    for(var i=0;i<24;i++){
     let t=(f32(i)+jitter)/24.;
     let ray=q+delta*t*.97;
     beam+=readAt(ray).a*(.4+.6*t);
    }
    beam=beam/16.8*exp(-d*5.4)*(1.-smoothstep(.41,.68,d));
   }
   return vec4f(blur,beam);
 }
 fn AO(q:vec2f,k:vec2f,z:f32)->f32{
   let delta=z-readAt(q+k).a;
   let other=z-readAt(q-k).a;
   // Only darken a crease if opposing taps disagree with a flat plane.
   return smoothstep(.005,.035,delta+other)*(1.-smoothstep(.09,.28,max(abs(delta),abs(other))));
 }
 @fragment fn resolve(@builtin(position) point:vec4f)->@location(0) vec4f{
   let size=vec2f(scene.R.w,scene.U.w);
   let q=point.xy/size;
   let xy=q-vec2f(.50,.52);
   let radius=smoothstep(.16,.62,length(xy*vec2f(1.13,.85)));
   let ray=xy*.072*min(1.,scene.F.w*.047)*radius;
   let raw=readAt(q);
   var film=raw.rgb;
   if(radius>.005){
    for(var i=1;i<=5;i++){
     let u=ray*(.10*f32(i));
     film+=readAt(q+u).rgb+readAt(q-u).rgb;
    }
    film/=11.;
   }
   if(raw.a<6.6){
    let k=vec2f(.0056,.0023)*size.y/size;
    let v=vec2f(-.0023,.0056)*size.y/size;
    let occ=AO(q,k,raw.a)+AO(q,v,raw.a)+AO(q,(k+v)*1.83,raw.a)+AO(q,(k-v)*1.83,raw.a);
    film*=1.-.096*occ;
   }
   let dx=vec2f(6.,2.)/size;
   let dy=vec2f(-dx.y,dx.x);
   let l=glowAt(q);
   let scattered=(l+(glowAt(q+dx)+glowAt(q-dx)+glowAt(q+dy)+glowAt(q-dy))*.25)*.5;
   film+=scattered.rgb*vec3f(.244,.22,.177);
   film+=scattered.a*vec3f(.47,.299,.133);
   // Film shoulder, preserving hue as the sun rolls into white.
   let bright=max(vec3f(0.),film-vec3f(.49));
   var c=sqrt(max(vec3f(0.),film-bright+bright/(vec3f(1.)+bright*1.96)));
   let luma=dot(c,vec3f(.22,.71,.07));
   c=mix(vec3f(luma),c,1.043);
   c=(c-.25)*1.058+.242;
   c+=vec3f(.018,.021,.028)*(1.-smoothstep(.0,.33,luma));
   let grain=fract(52.982*fract(dot(point.xy,vec2f(.0671,.00583))))-.5;
   return vec4f(c+grain*.018,1.);
 }
 `
  const module = d.createShaderModule({ code })
  if (module.getCompilationInfo) {
    let info = await module.getCompilationInfo()
    for (const msg of info.messages) if (msg.type === 'error') throw Error(msg.lineNum + ' ' + msg.message)
  }
  const pipelines = await Promise.all(
    ['extract', 'scatter', 'resolve'].map((entryPoint, i) =>
      d.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint, targets: [{ format: i === 2 ? format : hdr }] },
      }),
    ),
  )
  const tap = d.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  let images = [],
    views = [],
    bind
  return {
    resize(size) {
      images.forEach((i) => i.destroy())
      const small = size.map((n) => Math.ceil(n * 0.25))
      images = [size, small, small].map((size) =>
        d.createTexture({
          size,
          format: hdr,
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
        }),
      )
      views = images.map((i) => i.createView())
      this.view = views[0]
      bind = pipelines.map((pipe, i) => {
        const args = [{ buffer: uniforms }, views[i === 1 ? 1 : 0], tap]
        if (i === 2) args.push(views[2])
        return d.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries: args.map((resource, binding) => ({ resource, binding })),
        })
      })
    },
    run(cmd, view) {
      for (let i = 0; i < 3; i++) {
        const pass = cmd.beginRenderPass({
          colorAttachments: [
            {
              view: i === 2 ? view : views[i + 1],
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: [0, 0, 0, 0],
            },
          ],
        })
        pass.setPipeline(pipelines[i])
        pass.setBindGroup(0, bind[i])
        pass.draw(3)
        pass.end()
      }
    },
  }
}
export function glFilm(gl) {
  let p = gl.createProgram()
  const shaders = [
    'void main(){gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);}',
    `uniform sampler2D frameImage;
   uniform vec2 size;
   uniform float speed;
   out vec4 frag;
   vec3 sampleFilm(vec2 p){return texture(frameImage,p).rgb;}
   void main(){vec2 px=gl_FragCoord.xy;vec2 uv=px/size;${filter}frag=vec4(col,1.);}`,
  ]
  shaders.forEach((src, i) => {
    let shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)
    gl.shaderSource(shader, '#version 300 es\nprecision highp float;\n' + src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
  })
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  gl.useProgram(p)
  const image = gl.createTexture(),
    t = gl.TEXTURE_2D
  gl.bindTexture(t, image)
  gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  for (let a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(t, a, gl.CLAMP_TO_EDGE)
  let size = gl.getUniformLocation(p, 'size'),
    speed = gl.getUniformLocation(p, 'speed')
  const target = gl.createFramebuffer(),
    depth = gl.createRenderbuffer()
  let width = 0,
    height = 0
  function begin(w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    if (w === width && h === height) return
    width = w
    height = h
    gl.bindTexture(t, image)
    gl.texImage2D(t, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, image, 0)
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('Framebuffer unavailable')
  }
  function end(w, h, v) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.useProgram(p)
    gl.disable(gl.DEPTH_TEST)
    gl.bindTexture(t, image)

    gl.uniform2f(size, w, h)
    gl.uniform1f(speed, v)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.enable(gl.DEPTH_TEST)
  }
  return { begin, end }
}
