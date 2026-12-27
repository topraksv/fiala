/**
 * The living ground's picture: folds of light that flow like a sound wave, written once for every surface.
 * WebGL takes `GLSL` (`ground-gl.js`), Skia takes `SKSL` (`ground.native.tsx`); both wrap the one `BODY`.
 *
 * Plain JavaScript with no import and no build step: an Electron page loads this file as it is, and the
 * extension compiles it with `allowJs`.
 *
 * The body is the approved prototype's fragment (`design/shell2/runtime.js`), itself notal's with the fold
 * colours turned into uniforms. Its maths is not edited here: a change is made in the prototype first. It
 * stays inside what GLSL ES 1.00 and SkSL both compile: no `while`, no bit operation, no integer modulo.
 *
 * `at` counts pixels from the bottom left, as `gl_FragCoord` does. `ring` is a ripple's middle and radius in
 * those pixels: steady while `loop` is 1 (notal's record button), sent once and `age` seconds old while 0.
 * `d0..d3` and `n0..n3` are the four fold colours by day and by night, in channels of 0 to 255.
 */
export const BODY = `uniform vec2 size;uniform float time,dark,calm,age,warm,loop;uniform vec3 ring,d0,d1,d2,d3,n0,n1,n2,n3;
float fold(float d,float edge,float tail){return d>0.?exp(-d*tail):exp(d*edge);}
vec3 ground(vec2 at){
  vec2 from=at-ring.xy,bent=vec2(0.);float light=0.,away=length(from);
  if(ring.z>0.&&loop>.5&&away<ring.z*2.6)for(int k=0;k<2;k++){float p=fract(time*.16+float(k)*.5),w=exp(-pow((away-ring.z*(1.+p*.75))/(ring.z*.11),2.))*smoothstep(0.,.18,p)*(1.-p);bent-=from/max(away,1.)*w*ring.z*.26;light+=w;}
  if(ring.z>0.&&loop<.5)for(int k=0;k<2;k++){float p=age*.8-float(k)*.3;if(p>0.&&p<1.){float w=exp(-pow((away-ring.z*(1.+p*4.))/(ring.z*.4),2.))*smoothstep(0.,.15,p)*(1.-p);bent-=from/max(away,1.)*w*ring.z*.4;light+=w;}}
  vec2 q=(at+bent)/size;float x=q.x*min(size.x/size.y,2.2),y=q.y,t=time;
  vec3 c=mix(mix(vec3(226.,233.,240.)/255.,vec3(247.,244.,239.)/255.,y),mix(vec3(9.,14.,20.)/255.,vec3(20.,24.,29.)/255.,y),dark);
  float strength=mix(1.,.42,calm);
  for(int i=0;i<6;i++){
    float n=float(i),side=mod(n,2.)*2.-1.;
    float line=.1+n*.165+.085*sin(x*(1.5+n*.17)+t*(.21+n*.025)*side+n*1.9)+.036*sin(x*(3.4+n*.4)-t*.33+n*4.1);
    float d=(y-line)*side,glow=fold(d,95.,6.5+2.*sin(t*.17+n)),rim=exp(-abs(d)*150.);
    float pick=mod(n,4.);
    vec3 day=pick<.5?d0:pick<1.5?d1:pick<2.5?d2:d3;vec3 night=pick<.5?n0:pick<1.5?n1:pick<2.5?n2:n3;
    vec3 hue=mix(mix(day,night,dark)/255.,mix(vec3(246.,178.,128.),vec3(158.,70.,34.),dark)/255.,warm*(.35+.35*sin(n*2.4+t*.1)));
    c=mix(c,hue,glow*strength*mix(.62,.7,dark));
    float ray=.55+.45*sin(x*2.1-t*.4+n*2.),strings=0.;
    for(int k=1;k<5;k++){float m=float(k);strings+=exp(-abs(d-m*(.013+.009*sin(x*1.7+t*.23+n)))*420.)*(1.-m*.2);}
    c+=(rim*mix(.16,.13,dark)+strings*mix(.13,.07,dark))*strength*ray;
  }
  c+=light*mix(vec3(.10),mix(vec3(.3,.106,.082),vec3(.12),.35),warm)*mix(.9,1.,dark);
  c+=(fract(sin(dot(at,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  return c;
}
`;

/** A WebGL 1 fragment shader. */
export const GLSL = `precision highp float;
${BODY}void main(){gl_FragColor=vec4(ground(gl_FragCoord.xy),1.);}`;

/** A Skia runtime effect. Skia counts `xy` from the top left, so the wrapper turns it over and the body stays one. */
export const SKSL = `${BODY}vec4 main(vec2 xy){return vec4(ground(vec2(xy.x,size.y-xy.y)),1.);}`;

/** Every uniform the body declares. A host sets each of them: one left unset draws black folds in WebGL and throws in Skia. */
export const UNIFORMS = /** @type {const} */ (["size", "time", "dark", "calm", "age", "warm", "loop", "ring", "d0", "d1", "d2", "d3", "n0", "n1", "n2", "n3"]);

/**
 * The pace every host keeps, the prototype host's own. The picture starts `start` seconds in. One frame moves
 * it by at most `step` seconds, so a stalled page does not leap. Calm and warm close on what was asked at
 * `ease` a second. A pressed button's wave has left the picture `ripple` seconds on (the body's
 * `age*.8-.3<1`). `fps` is a browser's alone: a phone draws every frame (`ground.native.tsx` says why).
 */
export const PACE = /** @type {const} */ ({ start: 40, step: 0.1, ease: 2.2, ripple: 1.7, fps: 30 });
