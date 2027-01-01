export const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);} vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);
 vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
 vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;i=mod289(i);
 vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
 float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
 vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
 vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
 vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
 vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
 vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;
 return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec3 hash32(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yxz+33.33);return fract((p3.xxy+p3.yzz)*p3.zyx);}
`

export const FS_VERT =
  /* glsl */ "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }"

/* Fondo: manchas de sol alargadas en diagonal; la capa solo produce máscaras y el color sale de los uniforms. */
export const BG_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform float uTime,uAspect,uAngle,uScale,uStretch,uCoverage,uSoft,uChroma,uVar,uInt,uBlend,uHaloAmt; uniform vec3 uSky,uSkyB,uLightA,uLightB,uHalo;
${NOISE}
vec2 field(vec2 p, float t){
  vec2 q = vec2(p.x/uStretch, p.y)*uScale;
  float n = snoise(vec3(q*1.25+vec2(t*.22,0.), t*.07))*.62 + snoise(vec3(q*2.7+vec2(t*.3,4.), t*.11+3.))*.28 + snoise(vec3(q*5.2+vec2(t*.4,9.),t*.13))*.10;
  float m = snoise(vec3(p*uScale*.2+vec2(-t*.05,t*.035), t*.03+11.))*.5+.5;
  m += .35*snoise(vec3(p*uScale*.45+vec2(t*.04,-t*.02), t*.04+5.));
  return vec2(n*.5+.5, m);
}
float lit(vec2 f){ float cov = smoothstep(1.02-uCoverage*1.1, 1.3-uCoverage*1.1, f.y+.25); return smoothstep(.56-uSoft*.5,.56+uSoft*.5,f.x)*cov; }
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*2.; float c=cos(uAngle), s=sin(uAngle); p=mat2(c,-s,s,c)*p;
  vec2 off=vec2(0.,.02*uChroma);
  vec2 f=field(p,uTime);
  vec3 m=vec3(lit(field(p+off,uTime)), lit(f), lit(field(p-off,uTime)))*uInt;
  float halo=smoothstep(.2,.62,f.x)*smoothstep(.75-uCoverage*1.1,1.25-uCoverage*1.1,f.y+.25)*uHaloAmt;
  float v=snoise(vec3(p*uScale*.38+vec2(uTime*.03,3.7), uTime*.05+21.))*.5+.5;
  vec3 light=mix(uLightA,uLightB,smoothstep(.3,.7,v)*uVar);
  vec3 base=mix(uSkyB,uSky,smoothstep(0.,1.,vUv.y));
  vec3 cover=mix(mix(base,uHalo,min(halo,1.)), light, min(m,1.));
  vec3 add=base+uHalo*halo+light*m;
  gl_FragColor=vec4(mix(cover,add,uBlend),1.);
}`

export const COPY_FRAG =
  /* glsl */ "precision highp float; varying vec2 vUv; uniform sampler2D tMap; void main(){ gl_FragColor=texture2D(tMap,vUv); }"

export const GLASS_VERT = /* glsl */ `
varying vec3 vWp; varying vec3 vN; varying vec3 vOp;
void main(){ vOp=position; vec4 wp=modelMatrix*vec4(position,1.); vWp=wp.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*wp; }`

export const GLASS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vWp; varying vec3 vN; varying vec3 vOp;
uniform sampler2D tBack; uniform mat4 uProjView;
uniform float uTime,uIor,uThickness,uRoughness,uChroma,uDistortion,uDistScale,uDistSpeed,uGrain,uGrainSize,uMaxLod;
uniform vec3 uColTop,uColBottom,uEnvTop,uEnvBottom,uKey,uRimCol; uniform float uGradLo,uGradHi,uAlphaTop,uAlphaBottom,uEdge;
uniform float uReflect,uRim,uSpec,uShine,uBack,uYMin,uYMax;
${NOISE}
vec2 refrUV(vec3 n, vec3 v, float ior, float th){
  vec3 r=refract(-v,n,1./ior);
  vec4 c=uProjView*vec4(vWp+r*th,1.);
  return c.xy/c.w*.5+.5;
}
vec3 envColor(vec3 r){
  vec3 c=mix(uEnvBottom,uEnvTop,smoothstep(-.6,.8,r.y));
  c+=uKey*smoothstep(.45,1.,r.y)*1.1;
  c+=uKey*smoothstep(.82,.98,dot(r,normalize(vec3(-.65,.45,.6))))*1.6;
  return c;
}
void main(){
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  vec3 V=normalize(cameraPosition-vWp);
  float tt=uTime*uDistSpeed;
  vec3 q=vOp*uDistScale;
  vec3 dn=vec3(snoise(q+vec3(0.,0.,tt)), snoise(q+vec3(31.4,0.,tt)), snoise(q+vec3(0.,57.1,tt)));
  vec3 Nd=normalize(N+dn*uDistortion*.35);
  float ndv=clamp(dot(N,V),0.,1.);
  float fres=pow(1.-ndv,2.2);

  vec2 cell=floor(gl_FragCoord.xy/uGrainSize);
  float r0=hash12(cell+.5);
  float th=uThickness*mix(1.,.45,uBack);
  float lod=uRoughness*uMaxLod;
  vec3 trans=vec3(0.);
  for(int i=0;i<SAMPLES;i++){
    float fi=(float(i)+r0)/float(SAMPLES);
    vec3 jit=(hash32(cell+float(i)*17.31)-.5)*uRoughness*uGrain*.35;
    vec3 n=normalize(Nd+jit);
    float ca=uChroma*.09*fi;
    float t2=th*(1.+.25*fi);
    trans.r+=textureLod(tBack,refrUV(n,V,uIor*(1.+ca),t2),lod).r;
    trans.g+=textureLod(tBack,refrUV(n,V,uIor*(1.+ca*2.),t2),lod).g;
    trans.b+=textureLod(tBack,refrUV(n,V,uIor*(1.+ca*3.),t2),lod).b;
  }
  trans/=float(SAMPLES);

  float g=smoothstep(uGradLo,uGradHi,(vOp.y-uYMin)/(uYMax-uYMin));
  vec3 tint=mix(uColBottom,uColTop,g);
  float a=mix(uAlphaBottom,uAlphaTop,g);
  a=clamp(a+fres*uEdge,0.,1.)*mix(1.,.45,uBack);
  float dif=dot(N,normalize(vec3(-.35,.8,.5)))*.5+.5;
  vec3 col=mix(trans, tint*(.86+.22*dif), a);

  vec3 R=reflect(-V,Nd);
  float F=.04+.96*pow(1.-ndv,5.);
  float k=mix(1.,.3,uBack);
  col+=envColor(R)*F*uReflect*k;
  col+=uRimCol*pow(1.-ndv,3.)*(.45+.55*smoothstep(-.4,.9,R.y))*uRim*k;
  float sp=0.; float ndh; vec3 L;
  L=normalize(vec3(-.5,.8,.62));  ndh=max(dot(Nd,normalize(L+V)),0.); sp+=pow(ndh,uShine)*7.+pow(ndh,uShine*.06)*.30;
  L=normalize(vec3(.62,.62,.5));   ndh=max(dot(Nd,normalize(L+V)),0.); sp+=pow(ndh,uShine)*5.+pow(ndh,uShine*.06)*.16;
  L=normalize(vec3(.1,-.62,.78));  ndh=max(dot(Nd,normalize(L+V)),0.); sp+=pow(ndh,uShine*.5)*3.+pow(ndh,uShine*.04)*.10;
  L=normalize(vec3(-.15,.25,.95)); ndh=max(dot(Nd,normalize(L+V)),0.); sp+=pow(ndh,uShine*1.5)*5.;
  col+=uKey*sp*uSpec*k;
  gl_FragColor=vec4(col,1.);
}`

/* Rastro del puntero: campo de velocidad con memoria que se arrastra a sí mismo. */
export const TRAIL_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tPrev; uniform vec2 uMouse,uMousePrev,uVel; uniform float uRadius,uDiss,uAspect,uForce,uTexel;
void main(){
  vec2 v0=(texture2D(tPrev,vUv).rg-.5)*2.;
  vec2 uv=vUv-v0*vec2(1./uAspect,1.)*.012;
  vec4 p=texture2D(tPrev,uv)*.6+.1*(texture2D(tPrev,uv+vec2(uTexel,0.))+texture2D(tPrev,uv-vec2(uTexel,0.))+texture2D(tPrev,uv+vec2(0.,uTexel))+texture2D(tPrev,uv-vec2(0.,uTexel)));
  vec2 vel=(p.rg-.5)*2.*uDiss; float amt=p.b*uDiss;
  vel-=clamp(vel,-.006,.006); amt=max(amt-.004,0.);
  vec2 pa=vUv-uMousePrev, ba=uMouse-uMousePrev; pa.x*=uAspect; ba.x*=uAspect;
  float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-7),0.,1.); float d=length(pa-ba*h);
  float f=exp(-d*d/(uRadius*uRadius))*uForce;
  vel=mix(vel,uVel,f); amt=max(amt,f);
  gl_FragColor=vec4(vel*.5+.5,amt,1.);
}`

export const TRAIL_INIT_FRAG = /* glsl */ "void main(){ gl_FragColor=vec4(.5,.5,0.,1.); }"

export const FINAL_FRAG = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tScene,tTrail;
uniform float uStrength,uChroma,uTint,uAspect;
vec3 toSRGB(vec3 c){ c=clamp(c,0.,1.); return mix(c*12.92, 1.055*pow(c,vec3(1./2.4))-.055, step(.0031308,c)); }
void main(){
  vec3 tr=texture2D(tTrail,vUv).rgb; vec2 vel=(tr.rg-.5)*2.; float amt=tr.b;
  vec2 d=vel*vec2(1./uAspect,1.)*uStrength*.11;
  vec3 col;
  col.r=texture2D(tScene,vUv-d*(1.+uChroma)).r; col.g=texture2D(tScene,vUv-d).g; col.b=texture2D(tScene,vUv-d*(1.-uChroma)).b;
  float ph=atan(vel.y,vel.x)/6.2832+length(vel)*.8;
  vec3 irid=.5+.5*cos(6.2832*(ph+vec3(0.,.33,.67)));
  float k=smoothstep(.02,.6,length(vel))*uTint;
  col=mix(col, col*(.82+.36*irid)+irid*.08+vec3(.07,.03,.1), k*.55);
  col=toSRGB(col);
  gl_FragColor=vec4(col,1.);
}`

export const DOTS_FRAG = /* glsl */ `precision highp float;
uniform vec2 uRes; uniform float uScale,uCell,uSize,uRound,uAlpha; uniform vec3 uColor;
// Integral, desde 0 hasta x, de una rejilla 1D con un segmento [o, o+s) por celda.
float ramp(float x, float o, float s){
  return floor(x/uCell)*s + clamp(mod(x,uCell)-o, 0., s);
}
void main(){
  // Se trabaja en píxeles físicos de pantalla (celda entera) y cada fragmento toma la
  // cobertura exacta de su huella: puntos nítidos y sin moiré aunque el canvas tenga otra escala.
  float s=uSize*uCell;
  // Sin redondeo, el cuadrado ya cubre la celda con tamaño 1; más grande rompería la rampa.
  float sq=min(s, uCell);
  float o=(uCell-sq)*.5;
  vec2 origin=floor((uRes/uScale-uCell)*.5);
  vec2 a=floor(gl_FragCoord.xy)/uScale-origin;
  vec2 b=a+1./uScale;
  vec2 cover=vec2(ramp(b.x,o,sq)-ramp(a.x,o,sq), ramp(b.y,o,sq)-ramp(a.y,o,sq))*uScale;
  float alpha=cover.x*cover.y;
  if(uRound>0.){
    // Con redondeo la cobertura ya no es separable: SDF de caja redondeada evaluada en el centro
    // de la huella. El último factor atenúa los puntos más pequeños que la huella.
    vec2 p=mod((a+b)*.5, uCell)-uCell*.5;
    float hb=s*.5;
    float r=uRound*hb;
    vec2 q=abs(p)-hb+r;
    float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
    alpha=clamp(.5-d*uScale, 0., 1.)*min(1., s*uScale);
  }
  gl_FragColor=vec4(uColor, alpha*uAlpha);
}`
