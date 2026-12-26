// Shared shading functions. The small GLSL translation keeps WebGL2 fallback
// visually matched to the native WebGPU path, including the depth comparison.
// The same wind field bends both the visible foliage and its shadow.
// Roots and the center of each branch spray stay fixed.
const vegetation = `
vec3 sway(vec3 p,vec3 a){
 if(a.x<6.5||a.x>9.5){return p;}
 float phase=dot(p.xz,vec2(.49,.28))+.12*p.y;
 float t=params.cam.w;
 float wind=sin(phase+t*1.72)*.62+sin(phase*2.26-t*2.3)*.28+.1*sin(phase*4.26+t*4.1);
 float amount=.058*(1.-a.z)*(1.-a.z);
 if(a.x<7.5||a.x>8.75){amount=.065*length(a.yz-vec2(.5));}
 return p+vec3(-1.,.06,.35)*wind*amount;
}
float plantTile(float mat){
 if(mat>8.25&&mat<8.75){return 8.;}
 return floor(mat+.1)-2.;
}
`
const common = (mobile, direct) => `
float hash(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
 q+=vec3(dot(q,q.yzx+vec3(33.33)));
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 a=floor(p);
 vec2 f=fract(p);
 f=f*f*(vec2(3.)-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1.,0.)),f.x),mix(hash(a+vec2(0.,1.)),hash(a+vec2(1.,1.)),f.x),f.y);
}
float fbm(vec2 p){
 return ${mobile ? '.66*noise(p)+.34*noise(2.13*p)' : '.54*noise(p)+.267*noise(2.13*p)+.13*noise(p*4.32)+.063*noise(p*9.12)'};
}
vec3 haze(float sun){
 return mix(vec3(.60,.712,.833),vec3(1.,.881,.718),sun);
}
vec3 atmosphere(vec3 dir){
 vec3 sun=params.sun.xyz;
 float t=params.cam.w;
 float elev=max(0.,dir.y);
 float sd=max(dot(dir,sun),0.);
 float glow=pow(sd,5.);
 vec3 horizon=haze(glow);
 float az=atan2(dir.x,-dir.z);
 vec3 sky=panorama(vec2(.519+az*.159155,max(.006,.461-asin(elev)*.835)));
 sky=mix(sky,horizon,.64*exp(-elev*17.));
 sky=sky*mix(vec3(.93,.951,1.0),vec3(.675,.864,1.039),smoothstep(.031,.29,elev));
 sky=sky*sky;
 sky+=vec3(1.,.732,.428)*(.089*glow+.29*pow(sd,47.)+.96*pow(sd,277.)+3.8*pow(sd,1500.)+24.*smoothstep(.99984,.99993,sd));
 if(dir.y<0.){
  float depth=-params.cam.y/dir.y;
  vec2 p=(params.cam.xz+depth*dir.xz);
  vec2 coord=p*vec2(.146,.147);
  float swell=fbm(coord*.094);
  coord.y+=1.3*swell+.62*noise(coord*vec2(.75,.39));
  coord.x+=coord.y*.19;
  float wave=noise(coord*vec2(.87,2.7)+vec2(0.,t*.26))*.45+noise(coord*vec2(2.11,4.72)-vec2(t*.1,t*.45))*.34;
  wave+=noise(coord*vec2(4.6,9.3)+vec2(t*.42,t*.76))*.21;
  float fleck=noise(vec2(p.x+.16*sin(p.y*2.9+t),p.y)*vec2(2.4,5.8)-t*vec2(.18,.35));
  wave+=(fleck-.5)*.29;
  vec3 sea=mix(vec3(.078,.182,.234),vec3(.167,.356,.458),swell+.13*wave);
  sea+=vec3(.105,.112,.102)*smoothstep(.54,.82,wave);
  sea=mix(sea,vec3(.466,.613,.761),.73*exp(4.*dir.y));
  float refl=pow(max(0.,dot(normalize(dir.xz),normalize(sun.xz))),84.);
  sea+=vec3(1.,.882,.715)*refl*(.18+1.39*smoothstep(.54,.812,wave))*(1.+dir.y);
  sea+=vec3(.52,.48,.44)*smoothstep(.78,.921,wave);
  sky=mix(sea,horizon,exp(dir.y*22.));
  sky=sky*sky+vec3(1.2,.82,.49)*pow(refl,4.)*smoothstep(.65,.83,wave)*smoothstep(-.49,-.16,dir.y);
  sky+=vec3(.072,.045,.029)*glow*exp(dir.y*16.);
  if(depth<122.){
   vec2 rip=vec2(p.x+.18*sin(3.*p.y+t),p.y+.12*cos(p.x*4.+t));
   float wr=fbm(rip*vec2(2.6,5.1)+vec2(.16*t,.23*t));
   sky=mix(sky,vec3(.012,.079,.112)*(.38+1.1*wr)+vec3(.064,.126,.139)*smoothstep(.62,.83,wr),.86*(1.-smoothstep(12.,122.,depth)));
   if(params.palm.w>.0){
    float age=params.palm.w;
    float foam=fbm(rip*6.5-vec2(.2*t));
    float radial=length(p-params.palm.xy)+.67*(wr-.5)+.31*(foam-.5);
    float reach=.33+1.82*sqrt(age);
    float ring=1.-smoothstep(.015,.228,abs(radial-reach));
    float froth=(1.-smoothstep(reach*.26,reach,radial))*smoothstep(.27,.68,foam);
    float caustic=pow(max(0.,cos(17.*radial-age*4.)),6.)*(1.-smoothstep(.03,1.01,abs(radial-reach)));
    sky+=vec3(.58,.79,.81)*(.73*ring*foam+.94*froth+.16*caustic)*(.99-.38*age);
   }
  }
 }
 return sky;
}
float stripe(float d,float w,float aa){return 1.-smoothstep(max(.0,w-aa),w+aa,d);}
// Reduce only the vegetation between a crash camera and the rider.
// Keep its full shadow on the ground, including when it is out of view.
vec4 foliage(vec3 pos,vec3 attr,float lod){
 float mat=attr.x;
 vec4 sampleColor=vec4(1.);
 if(mat>6.5&&mat<10.5){
  vec3 delta=pos-params.cam.xyz;
  float viewDistance=length(delta);
  float visibility=smoothstep(.38,1.37,viewDistance);
  if(params.subject.w>.5){
   vec3 subjectDir=params.subject.xyz-params.cam.xyz;
   float t=dot(delta,subjectDir)/max(dot(subjectDir,subjectDir),.01);
   float radius=length(delta-subjectDir*clamp(t,0.,1.));
   float openView=smoothstep(.52,1.13,radius)+smoothstep(.99,1.08,t);
   visibility*=min(1.,openView);
  }
  if(mat<9.5){
   // Prevent the repeating texture sampler from bringing the bases of
   // grass blades back over their tips or filling an edge-on spray.
   float level=min(lod,log2(max(1.,viewDistance*2.8)));
   sampleColor=tile(attr.yz,int(plantTile(mat)),level);
   float edge=min(min(attr.y,1.-attr.y),attr.z);
   visibility*=smoothstep(.012,.073,edge);
   float cover=smoothstep(.11,.62,sampleColor.a);
   sampleColor=vec4(sampleColor.rgb,cover);
  }
  sampleColor=vec4(sampleColor.rgb,sampleColor.a*visibility);
 }
 return sampleColor;
}
// Sign coordinates are in metres, mirrored for left turns. Filter the paint
// over a pixel so a distant border can be narrower than a single sample.
float signInk(vec2 p,float mat,vec2 footprint){
 float w=clamp(.7*max(footprint.x,footprint.y),.001,.26);
 if(mat>16.5){
  float chevron=max(abs(p.x+.76*abs(p.y)-.17)-.13,abs(p.y)-.423);
  return 1.-smoothstep(-w,w,chevron);
 }
 float edge=abs(p.x)+abs(p.y);
 float border=smoothstep(.713-w,.713+w,edge)-smoothstep(.756-w,.756+w,edge);
 vec2 q=p+vec2(.138,.104);
 float stem=max(abs(q.x)-.075,abs(q.y+.143)-.143);
 float bend=length(q-vec2(clamp(.5*(q.x+q.y),0.,.215)))-.075;
 float along=.7071*(p.x+p.y);
 float across=.7071*abs(p.y-p.x-.034);
 float head=max(.112-along,along+1.16*across-.421);
 float arrow=1.-smoothstep(-w,w,min(stem,min(bend,head)));
 return max(border,arrow);
}
vec3 surface(vec3 pos,vec3 normIn,vec3 color,vec3 attr,vec2 footprint,float shadow,vec4 leaves){
 vec3 delta=pos-params.cam.xyz;
 float distance=length(delta);
 vec3 dir=delta/distance;
 vec3 sun=params.sun.xyz;
 vec3 N=normalize(normIn);
 if(dot(N,dir)>0.){N=-N;}
 vec3 albedo=color;
 float mat=attr.x;
 float spec=0.;
 float farLod=max(0.,log2(.32*distance));
 float occlusion=1.;
 float back=0.;
 if(mat>15.5){
  albedo=mix(color,vec3(.092,.099,.118),signInk(attr.yz,mat,footprint));
  if(dot(normIn,dir)>0.){albedo=vec3(.52,.52,.49);}
 }else if(mat>13.5){albedo=color;}else if(mat>12.5){return color;}else if(mat>.5 && mat<1.5){
  float aa=min(.12,footprint.x);
  vec2 p=attr.yz;
  float x=abs(p.x);
  vec2 texP=p*vec2(.171,.157)+vec2(.063*noise(p*.33),.01);
  float m=max(0.,log2(.32*distance));
  float asphalt=tile(texP,0,m).x;
  float fine=tile(p*vec2(.37,.44),0,m+.83).x;
  float rough=asphalt*.69+fine*.31;
  float grain=hash(floor(p*218.))-.5;
  float stains=fbm(vec2(p.x*1.204,p.y*.134));
  float wear=.03*(noise(p*vec2(12.,.023))-.5)+.112*(stains-.5);
  float track=.031*cos(3.32*p.x+.135*sin(p.y*.43));
  float patchiness=noise(vec2(p.x*.84,p.y*.25));
  track+=.041*(patchiness-.55);
  albedo=vec3(1.,.972,.943)*(.085+.78*rough+wear+track+.031*grain);
  float paint=.84*clamp(rough*3.4+wear*3.-.37,0.,1.);
  float line=stripe(abs(x-.123),.052,aa);
  float edge=stripe(abs(x-3.90),.060,aa);
  albedo=mix(albedo,vec3(.94,.661,.242),line*paint);
  albedo=mix(albedo,vec3(.907,.89,.826),edge*paint*.85);
  float cat=stripe(abs(fract(p.y/9.)-.5)*9.,.063,aa)*stripe(x,.043,aa);
  albedo+=vec3(.5,.382,.218)*cat;
  albedo=mix(albedo,tile(p*.31,3,m).rgb,smoothstep(4.00,4.33,x+rough*.21)*.8);
  vec2 dp=vec2(.0018,0.)*exp2(min(m,4.));
  vec2 bumps=vec2(tile(texP+dp.xy,0,m).r,tile(texP+dp.yx,0,m).r)-vec2(asphalt);
  N=normalize(N+vec3(bumps.x,0.,bumps.y)*.39);
  float refl=max(dot(reflect(dir,N),sun),0.);
  float sheen=clamp(.89-rough+grain*.28-track*2.+patchiness*.19,.14,1.);
  spec=(.012+.22*pow(refl,12.)+1.24*pow(refl,83.))*sheen*sheen;
  occlusion=1.-.47*smoothstep(3.37,4.41,x);
 }else if(mat>3.5 && mat<4.5){
  vec3 w=pow(abs(N),vec3(4.)); w/=dot(w,vec3(1.));
  vec3 t=pos*.245;
  float m=farLod;
  vec3 a=tile(t.zy,1,m).rgb*w.x+tile(t.xz,1,m).rgb*w.y+tile(t.xy,1,m).rgb*w.z;
  vec3 nd=tile(t.zy,2,m).zyx*w.x+tile(t.xz,2,m).xzy*w.y+tile(t.xy,2,m).xyz*w.z-vec3(.5);
  N=normalize(N+.98*(nd-N*dot(nd,N)));
  float banding=fbm(pos.xz*.48+vec2(pos.y*.86));
  float ribs=fbm(pos.xz*.094+vec2(.015,.313)*pos.y);
  banding=mix(banding,1.85*ribs-.52,.33);
  a*=.64+.50*noise(pos.xz*.33+vec2(.31,-.13)*pos.y);
  albedo=(a*vec3(.93,1.01,1.12)+vec3(.041))*mix(.67,1.38,banding)*(.87+.26*color.r);
  occlusion=clamp(.34+a.r*1.18,.55,1.);
 }else if(mat>4.5&&mat<6.5){
  vec2 p=pos.xz+vec2(.63,.29)*pos.y;
  float m=farLod;
  vec3 dry=tile(p*.244,3,m).rgb;
  vec3 valley=tile(p*.029,4,m-2.).rgb;
  float scrub=smoothstep(.21,.74,valley.g-.34*valley.b+fbm(p*.074)*.38);
  vec3 soil=mix(dry*vec3(1.14,.99,.81),valley*vec3(.92,.76,.62),scrub);
  albedo=soil*(.62+.62*fbm(p*.19));
  if(abs(N.y)<.91){
   vec3 crags=tile((pos.zy+pos.xx*vec2(.35,.13))*.14,1,m).rgb;
   albedo=mix(albedo,crags*vec3(.79,.86,.96),1.-smoothstep(.32,.91,abs(N.y)));
  }
  if(mat>5.5){albedo=albedo*.62+vec3(.018,.036,.055);}
 }else if(mat>6.5&&mat<9.5){
  float grass=1.-smoothstep(.01,.25,abs(mat-8.));
  float herb=1.-smoothstep(.01,.25,abs(mat-8.5));
  float stalk=grass+herb;
  float tip=1.-attr.z;
  float clump=fbm(pos.xz*1.26+vec2(.28,.81)*pos.y);
  vec3 tint=mix(vec3(.84,.96,1.04),vec3(1.14,1.08,.84),smoothstep(.21,.78,clump));
  albedo=leaves.rgb*color*mix(tint,vec3(1.06,1.,.94),stalk);
  occlusion=(.64+.54*clump)*mix(.78+.22*tip,.37+.76*tip,stalk);
  vec3 leafN=normalize(normIn+vec3(.13,.63,.04));
  vec3 grassN=normalize(vec3(.25*N.x,.56+.34*tip,.28*N.z));
  N=mix(leafN,grassN,stalk);
  float glow=pow(max(dot(dir,sun),0.),3.);
  float transmission=(.14+.86*glow)*(.12+.88*shadow);
  back=transmission*mix(.36,.51,grass)*(.04+leaves.g*leaves.g)*mix(.72,tip,stalk);
  back+=.26*herb*max(leaves.r-leaves.g,0.);
 }else if(mat>9.5&&mat<10.5){
  vec2 grain=attr.yz*vec2(38.,5.6);
  grain.x+=3.1*noise(grain*.16)+.84*noise(grain*.61);
  float groove=fbm(grain);
  float rind=tile(grain*.074,1,farLod+.5).r;
  float fissure=smoothstep(.26,.54,groove);
  float fleck=fbm(pos.xz*16.+vec2(1.3,7.)*pos.y);
  albedo*=.19+.42*rind+.35*groove+.33*fissure+.29*fleck;
  albedo=mix(albedo,vec3(.43,.449,.274),.58*smoothstep(.63,.82,fleck));
  N=normalize(N+.43*(groove-.5)*vec3(1.,.27,-.86)+.41*(rind-.43)*vec3(-.3,.66,.87));
 }else if(mat>11.5){
  vec2 uv=attr.yz;
  vec2 p=vec2(uv.x*1.44,(uv.y-.654)*.735);
  float rad=length(p);
  float stroke=1.-smoothstep(.003,.006,abs(rad-.136));
  float crest=.018*sin(p.x*38.+1.)+.045*p.x-.014;
  float disk=1.-smoothstep(.047,.052,length(p-vec2(.021,.039)));
  vec3 dye=mix(vec3(.115,.194,.253),vec3(.79,.323,.14),disk);
  float wave=1.-smoothstep(.003,.005,abs(p.y-crest));
  float lower=1.-smoothstep(.003,.005,abs(p.y-crest+.021));
  float base=1.-smoothstep(.003,.005,abs(p.y-crest+.042));
  float emblem=max(stroke,max(max(wave,max(lower,base)),disk)*(1.-smoothstep(.106,.112,rad)));
  albedo=mix(albedo,dye,emblem*.93);
  albedo*=.958+.075*noise(uv*324.)+.016*sin(267.*uv.x+uv.y*5.)*(1.-uv.y);
 }else if(mat>10.5){
  albedo*=.87+.22*noise(attr.yz*214.)+.09*noise(attr.yz*13.);
 }
 // Linear-light sun, open-sky fill and warm indirect bounce from the road.
 float diffuse=max(dot(N,sun),0.);
 float hemi=clamp(.5+.5*N.y,0.,1.);
 float sd=max(dot(dir,sun),0.);
 float grazing=1.-clamp(-dot(dir,N),.0,1.);
 vec3 indirect=mix(vec3(.152,.104,.082),vec3(.21,.267,.381),hemi*hemi);
 vec3 key=vec3(1.,.758,.445);
 float cloud=.78+.26*smoothstep(.17,.59,noise(pos.xz*.013));
 vec3 direct=key*(3.94*diffuse+.079)*shadow*cloud;
 vec3 c=albedo*albedo*(indirect*occlusion+direct*mix(.67,1.,occlusion));
 c+=key*(spec*shadow+back);
 if(mat>1.5&&mat<2.5){
  c+=key*1.65*pow(max(dot(reflect(dir,N),sun),0.),48.)*shadow;
  c+=vec3(.114,.174,.244)*pow(grazing,3.)*hemi;
 }
 if(mat>15.5){
  // Reflective paint stays legible as the face crosses dappled shadow.
  c=mix(albedo*albedo*vec3(.65,.61,.52),c,.32);
 }else if(mat>13.5){
  vec3 mirror=reflect(dir,N);
  float window=step(14.5,mat);
  vec3 reflection=mix(vec3(.042,.03,.017),vec3(.33,.49,.69),smoothstep(-.19,.52,mirror.y));
  c+=reflection*(.054+.52*window+.19*pow(grazing,4.));
  c+=key*1.86*pow(max(dot(mirror,sun),0.),94.)*shadow;
 }
 if((mat>2.5&&mat<3.5)||(mat>10.5&&mat<12.5)){
  float rim=pow(grazing,3.1);
  c+=rim*key*(.083+.73*shadow*pow(sd,4.));
  c+=albedo*albedo*vec3(.087,.078,.067)*hemi;
 }
 if(mat>.5&&mat<1.5&&distance<45.){
  vec2 q=pos.xz-params.car.xy;
  vec2 v=params.car.zw;
  vec2 deltaCar=abs(vec2(dot(v,q),dot(vec2(v.y,-v.x),q)));
  c*=1.-.85*(1.-smoothstep(.54,1.22,deltaCar.y))*(1.-smoothstep(1.65,2.63,deltaCar.x));
 }
 if(mat>.5&&mat<1.5&&distance<11.){
  vec2 offset=pos.xz-params.board.xy;
  vec2 direction=normalize(params.board.zw);
  vec2 local=vec2(dot(offset,direction),dot(offset,vec2(direction.y,-direction.x)));
  vec2 wheel=(abs(local)-vec2(.388,.143))*vec2(15.,16.);
  float contact=.62*exp(-dot(wheel,wheel));
  vec2 under=local*vec2(1.7,5.5);
  contact+=.39*exp(-dot(under,under));
  vec2 glove=(pos.xz-params.palm.xy)*10.;
  contact+=.61*params.palm.z*exp(-dot(glove,glove));
  c*=1.-clamp(contact,0.,.84);
 }
 float warm=pow(sd,7.);
 // Match air over dark headlands to the sea under them.
 if(mat>5.5&&mat<6.5){
  float shelf=smoothstep(0.,.1,-dir.y);
  vec3 coastal=mix(vec3(.217,.29,.386),vec3(.052,.099,.147),shelf);
  return mix(c*.48,coastal,.83*(1.-exp(-distance*.0036)));
 }

 float fog=1.-exp(-max(distance-4.,0.)*.00235);
 vec3 air=mix(vec3(.194,.271,.395),vec3(.908,.626,.366),warm*.71);
 c=mix(c,air,.646*fog);
 vec3 mist=haze(warm);
 c=mix(c,mist*mist,.83*(1.-exp(-max(distance-195.,0.)*.00079)));
 c+=vec3(.86,.495,.213)*(.073*pow(sd,10.)+.33*pow(sd,53.))*min(1.,.018*distance);
 return c;
}
vec4 finishColor(vec3 color,vec2 coord){
 vec2 v=coord*coord;
 float vignette=1.-.163*dot(v,v);
 ${
   direct
     ? `
 vec3 k=max(vec3(0.),color*vignette);
 vec3 hi=max(vec3(0.),k-vec3(.52));
 vec3 c=sqrt(k-hi+hi/(vec3(1.)+hi*2.08));
 ${
   mobile
     ? `
 float lum=dot(c,vec3(.22,.71,.07));
 c=(mix(vec3(lum),c,1.05)-.25)*1.058+.242;
 c+=vec3(.018,.021,.028)*(1.-smoothstep(.0,.33,lum));`
     : ''
 }
 return vec4(c,1.);`
     : 'return vec4(max(vec3(0.),color*vignette),1.);'
 }
}

`
// Convert a restricted set of float/vector declarations to WGSL.
function wg(src) {
  return src
    .replace(
      /(float|vec[234]) (\w+)\(([^)]*)\)\{/g,
      (_, type, id, args) =>
        'fn ' +
        id +
        '(' +
        args
          .split(',')
          .map((a) => a.replace(/(\w+) (\w+)/, '$2:$1'))
          .join(',') +
        ')->' +
        type +
        '{',
    )
    .replace(/(float|vec[234]) (\w+)=/g, 'var $2:$1=')
    .replace(/\bint\(/g, 'i32(')
    .replace(/\bfloat\b/g, 'f32')
    .replace(/\bvec([234])\b/g, 'vec$1f')
}
export const wgsl = (mobile = false) =>
  `
struct Scene {
 view: mat4x4f, light:mat4x4f, cam:vec4f, R:vec4f, U:vec4f, F:vec4f, sun:vec4f, board:vec4f, palm:vec4f, car:vec4f, subject:vec4f
}
@group(0) @binding(0) var<uniform> params:Scene;
@group(0) @binding(1) var shadowTex:texture_depth_2d;
@group(0) @binding(2) var samp:sampler_comparison;
@group(0) @binding(3) var tiles:texture_2d_array<f32>;
@group(0) @binding(4) var linearSamp:sampler;
@group(0) @binding(5) var skyMap:texture_2d<f32>;
fn tile(p:vec2f,i:i32,m:f32)->vec4f{return textureSampleLevel(tiles,linearSamp,p,i,m${mobile ? '-1.' : ''});}
fn panorama(p:vec2f)->vec3f{return textureSampleLevel(skyMap,linearSamp,p,0.).rgb;}
` +
  wg(vegetation) +
  `
struct Vertex {
 @location(0) p:vec3f, @location(1) n:vec3f, @location(2) c:vec3f, @location(3) a:vec3f
}
struct Varying {
 @builtin(position) clip:vec4f,@location(0) p:vec3f,@location(1) n:vec3f,@location(2) c:vec3f,@location(3) a:vec3f
}
struct DepthVertex { @builtin(position) clip:vec4f, @location(0) a:vec3f }
@vertex fn vsShadow(v:Vertex)->DepthVertex {
 return DepthVertex(params.light*vec4f(sway(v.p,v.a),1.),v.a);
}
@fragment fn fsShadow(v:DepthVertex){
 if(v.a.x>6.5&&v.a.x<9.5){
  if(tile(v.a.yz,i32(plantTile(v.a.x)),2.).a<.37){discard;}
 }
}
@vertex fn vs(v:Vertex)->Varying {
 let pos=sway(v.p,v.a);
 return Varying(params.view*vec4f(pos,1.),pos,v.n,v.c,v.a);
}
@vertex fn vsSky(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(f32((i<<1u)&2u)*2.-1., f32(i&2u)*2.-1.,1.,1.);
}
` +
  wg(common(mobile, mobile)) +
  `
fn screen(p:vec4f)->vec2f {
 return p.xy*vec2f(2./params.R.w,-2./params.U.w)+vec2f(-1.,1.);
}
@fragment fn fsSky(@builtin(position) p:vec4f)->@location(0) vec4f {
 let uv=screen(p);
 let ray=normalize(params.F.xyz+params.R.xyz*uv.x+params.U.xyz*uv.y);
 return vec4f(finishColor(atmosphere(ray),uv).rgb,${mobile ? '1.' : '14.'});
}
// Encode cutout coverage in the four MSAA samples. Alpha stores log depth.
${mobile ? '' : 'struct SurfaceOut { @location(0) color:vec4f, @builtin(sample_mask) mask:u32 }'}
@fragment fn fs(v:Varying)->${mobile ? '@location(0) vec4f' : 'SurfaceOut'} {
 let wd=fwidth(v.a.yz);
 if(v.p.y < 0.){discard;}
 let leaves=foliage(v.p,v.a,max(0.,log2(max(.001,max(wd.x,wd.y))*660.)));
 ${mobile ? 'if(leaves.a<.46){discard;}' : 'let count=u32(leaves.a*4.+.5); if(count==0u){discard;}'}
 let p=(params.light*vec4f(v.p,1.)).xyz;
 let uv=p.xy*vec2f(.5,-.5)+vec2f(.5);
 let bias=.00024+.00073*(1.-abs(dot(v.n,params.sun.xyz)));
 let z=p.z-bias;
 ${
   mobile
     ? 'let s=textureSampleCompareLevel(shadowTex,samp,uv,z);'
     : ` let off=vec2f(.00036,.00015);
 let s=(textureSampleCompareLevel(shadowTex,samp,uv+off,z)+textureSampleCompareLevel(shadowTex,samp,uv-off,z)+textureSampleCompareLevel(shadowTex,samp,uv+vec2f(-off.y,off.x),z)+textureSampleCompareLevel(shadowTex,samp,uv+vec2f(off.y,-off.x),z))*.25;
`
 }
 let shadow=mix(s,1.,smoothstep(.87,.995,max(abs(p.x),abs(p.y))));
 let c=surface(v.p,v.n,v.c,v.a,wd,shadow,leaves);
 ${
   mobile
     ? 'return finishColor(c,screen(v.clip));'
     : `
 let coverage=array<u32,5>(0u,1u,9u,13u,15u);
 return SurfaceOut(vec4f(finishColor(c,screen(v.clip)).rgb,log2(1.+distance(v.p,params.cam.xyz))),coverage[count]);`
 }
}
`
const header =
  `#version 300 es
precision highp float;
precision highp sampler2DShadow;
layout(std140) uniform Scene {
 mat4 view; mat4 light; vec4 cam; vec4 R; vec4 U; vec4 F; vec4 sun; vec4 board; vec4 palm; vec4 car; vec4 subject;
}params;
` + vegetation
export const glsl = (mobile = false) =>
  ['shadow', 'main', 'sky'].map((name, i) => [
    header +
      `
 layout(location=0)in vec3 pos;layout(location=1)in vec3 nor;layout(location=2)in vec3 color;layout(location=3)in vec3 attr;
 out vec3 p,n,c,a;
 void main(){` +
      [
        'gl_Position=params.light*vec4(sway(pos,attr),1.);a=attr;',
        'p=sway(pos,attr);gl_Position=params.view*vec4(p,1.);n=nor;c=color;a=attr;',
        'gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,1.,1.);',
      ][i] +
      '}',
    header +
      `
 uniform sampler2DShadow tex;
 uniform highp sampler2DArray tiles;
 uniform sampler2D skyMap;
 vec4 tile(vec2 p,int i,float m){return textureLod(tiles,vec3(p,float(i)),m${mobile ? '-1.' : ''});}
 vec3 panorama(vec2 p){return textureLod(skyMap,p,0.).rgb;}
 float atan2(float x,float y){return atan(x,y);}
 in vec3 p,n,c,a;
 out vec4 frag;
 ` +
      common(mobile, true) +
      `
 void main(){
 vec2 coord=2.*gl_FragCoord.xy/vec2(params.R.w,params.U.w)-1.;` +
      [
        'if(a.x>6.5&&a.x<9.5&&tile(a.yz,int(plantTile(a.x)),2.).a<.37)discard;',
        `vec3 q=(params.light*vec4(p,1.)).xyz;
 float bias=.00024+.00073*(1.-abs(dot(n,params.sun.xyz)));
 float s=texture(tex,q*.5+vec3(.5,.5,.5-bias));
 float shadow=mix(s,1.,smoothstep(.87,.995,max(abs(q.x),abs(q.y))));
 vec2 wd=fwidth(a.yz);if(p.y<0.)discard;vec4 leaves=foliage(p,a,max(0.,log2(max(.001,max(wd.x,wd.y))*660.)));
 if(leaves.a<.46)discard;
 frag=finishColor(surface(p,n,c,a,wd,shadow,leaves),coord);`,
        'frag=finishColor(atmosphere(normalize(params.F.xyz+params.R.xyz*coord.x+params.U.xyz*coord.y)),coord);',
      ][i] +
      '}',
  ])
