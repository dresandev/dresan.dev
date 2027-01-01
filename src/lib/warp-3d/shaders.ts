/* El interior del portal se dibuja en espacio de pantalla (sRGB) y se linealiza al leerlo,
   porque el vidrio y el compuesto trabajan en lineal. */
const TO_LINEAR = /* glsl */ `
vec3 toLinear(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045,c)); }`

/* Líneas de luz: tiras instanciadas que viajan hacia la cámara. */
export const LINES_VERT = /* glsl */ `
attribute float aA,aR,aZ,aLen,aSpd,aSeed; attribute vec3 aCol;
uniform float uTravel,uDepth,uDensity,uStretch,uWidth,uHole,uSpin,uLen;
varying vec3 vCol; varying float vA;
void main(){
  float head=-uDepth*(1.-fract(aZ+uTravel*aSpd));
  float z=head-aLen*uStretch*uLen*(1.-position.y);
  float ang=aA+uSpin;
  vec2 d=vec2(cos(ang),sin(ang)); vec2 n=vec2(-d.y,d.x);
  vec3 p=vec3(d*aR+n*position.x*uWidth*(1.+.065*(-z)), z);
  float rad=aR/max(-z,.1);
  vA=step(aSeed,uDensity)*(1.-smoothstep(uDepth*.5,uDepth,-z))*smoothstep(uHole,uHole*1.6+.02,rad)*(.75+.25*position.y);
  vCol=aCol;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`

export const LINES_FRAG = /* glsl */ `
uniform float uOp; varying vec3 vCol; varying float vA;
void main(){ gl_FragColor=vec4(vCol,vA*uOp); }`

/* Anillos de luz sobre las paredes de un cilindro abierto. */
export const RINGS_VERT = /* glsl */ `
varying vec2 vUv; varying float vZ;
void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.); vZ=wp.z; gl_Position=projectionMatrix*viewMatrix*wp; }`

export const RINGS_FRAG = /* glsl */ `
uniform float uTravel,uDepth,uTime,uOp; uniform vec3 uC1,uC2,uC3;
varying vec2 vUv; varying float vZ;
void main(){
  float rv=(vZ-uTravel*uDepth)/2.6;
  float dist=abs(fract(rv-.5)-.5);
  float ring=1.-min(dist/(fwidth(rv)*2.6),1.);
  float glow=(1.-min(dist*5.,1.))*.22;
  float fade=(1.-smoothstep(uDepth*.2,uDepth*.8,-vZ))*smoothstep(0.,6.,-vZ);
  vec3 col=mix(uC1,uC2,.5+.5*sin(vUv.x*12.566+uTime*.6+rv*.15));
  col=mix(col,uC3,.5+.5*sin(rv*.9));
  gl_FragColor=vec4(col,clamp((ring+glow)*fade*uOp,0.,1.));
}`

export const FILL_FRAG = /* glsl */ `
precision highp float; uniform vec3 uColor;
void main(){ gl_FragColor=vec4(uColor,1.); }`

/* Fondo de la sección: transparente (se ve la página) o, con uTunnel=1, el túnel a pantalla completa.
   Con uOpaque=1 rellena con el color de la página: es lo que refracta el vidrio. */
export const BACKDROP_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tWarp; uniform float uTunnel,uOpaque; uniform vec3 uPage;
${TO_LINEAR}
void main(){
  vec3 warp=uTunnel>.5 ? toLinear(texture2D(tWarp,vUv).rgb) : vec3(0.);
  gl_FragColor=uOpaque>.5 ? vec4(mix(uPage,warp,uTunnel),1.) : vec4(warp,uTunnel);
}`

/* Al final del vidrio: con uPortal → 1 el objeto deja ver el interior. */
export const PORTAL_UNIFORMS = /* glsl */ `
uniform sampler2D uWarp; uniform vec2 uRes; uniform float uPortal;
${TO_LINEAR}`

export const PORTAL_MIX = /* glsl */ `
if(uPortal>.001) col=mix(col,toLinear(texture2D(uWarp,gl_FragCoord.xy/uRes).rgb),uPortal);
gl_FragColor=vec4(col,1.);`

/* Compuesto para el canvas transparente, con la distorsión del rastro del puntero del hero (FINAL_FRAG).
   Cada canal se separa sobre el color de la página: sin fondo detrás, la separación de color dejaría
   bordes de colores puros. La mezcla con la página se hace en sRGB, como la hará el navegador:
   mezclar en lineal aclara los bordes semitransparentes (halo blanco). */
export const OUTPUT_FRAG = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tMap,tTrail;
uniform float uStrength,uChroma,uTint,uAspect; uniform vec3 uPage;
vec3 toSRGB(vec3 c){ c=clamp(c,0.,1.); return mix(c*12.92, 1.055*pow(c,vec3(1./2.4))-.055, step(.0031308,c)); }
vec4 overPage(vec2 uv, vec3 page){
  vec4 c=texture2D(tMap,uv);
  vec3 rgb=c.a>0. ? toSRGB(c.rgb/c.a) : vec3(0.);
  return vec4(mix(page,rgb,c.a),c.a);
}
void main(){
  vec3 page=toSRGB(uPage);
  vec2 vel=(texture2D(tTrail,vUv).rg-.5)*2.;
  vec2 d=vel*vec2(1./uAspect,1.)*uStrength*.11;
  vec4 cr=overPage(vUv-d*(1.+uChroma),page), cg=overPage(vUv-d,page), cb=overPage(vUv-d*(1.-uChroma),page);
  float a=max(cg.a,max(cr.a,cb.a));
  if(a<=0.){ gl_FragColor=vec4(0.); return; }
  vec3 col=vec3(cr.r,cg.g,cb.b);
  float ph=atan(vel.y,vel.x)/6.2832+length(vel)*.8;
  vec3 irid=.5+.5*cos(6.2832*(ph+vec3(0.,.33,.67)));
  float k=smoothstep(.02,.6,length(vel))*uTint;
  col=mix(col, col*(.82+.36*irid)+irid*.08+vec3(.07,.03,.1), k*.55);
  gl_FragColor=vec4(max(col-page*(1.-a),0.),a);
}`
