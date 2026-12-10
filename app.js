/* Last Light: a physically traced fall into a black hole, and a flight through a wormhole. MIT license. */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const cv = $('#c');
let gl = null;
try { gl = cv.getContext('webgl2', {antialias:false, alpha:false, depth:false, stencil:false, powerPreference:'high-performance'}); } catch (e) {}
if (!gl) { $('#nogl').hidden = false; $('#intro').hidden = true; return; }

/* ------------------------------------------------------------------ settings */
const C = 299792458, RS_SUN = 2953.25, YEAR = 31557600;
const MASSES = [
  {name:'Stellar', sub:'10 Suns', M:10},
  {name:'Sgr A*', sub:'4.3 million Suns', M:4.3e6},
  {name:'M87*', sub:'6.5 billion Suns', M:6.5e9},
];
const S = {mass:1, dop:1, disk:1, temp:5800, q:'auto', snd:1};
/* Saved settings are validated field by field: every project site under the same
   github.io account shares one origin, and so one localStorage. */
try {
  const v = JSON.parse(localStorage.getItem('lastlight-v1') || '{}');
  if (v && typeof v === 'object' && !Array.isArray(v)){
    if ([0, 1, 2].includes(v.mass)) S.mass = v.mass;
    if (v.dop === 1 || v.dop === 0.3) S.dop = v.dop;
    if (v.disk === 0 || v.disk === 1) S.disk = v.disk;
    if (Number.isFinite(v.temp)) S.temp = Math.min(14000, Math.max(3000, Math.round(v.temp)));
    if (['low', 'auto', 'high'].includes(v.q)) S.q = v.q;
    if (v.snd === 0 || v.snd === 1) S.snd = v.snd;
  }
} catch (e) {}
const save = () => { try { localStorage.setItem('lastlight-v1', JSON.stringify(S)); } catch (e) {} };
const rsM = () => RS_SUN * MASSES[S.mass].M;
const rsC = () => rsM() / C;
const QUAL = {low:{steps:150, k:0.1, max:0.5}, auto:{steps:240, k:0.07, max:1.0}, high:{steps:420, k:0.045, max:1.0}};
const coarse = matchMedia('(pointer:coarse)').matches;
const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ------------------------------------------------------------------ shaders */
const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

let HDR = true;
const head = () => `#version 300 es
precision highp float;
precision highp int;
#define ENC ${HDR ? 0 : 1}
in vec2 vUv;
out vec4 o;
vec3 enc(vec3 c){
#if ENC
  return c/(1.0 + c);
#else
  return c;
#endif
}
vec3 dec(vec3 c){
#if ENC
  return c/max(1.0 - c, 1e-3);
#else
  return c;
#endif
}
`;

const LIB = `
const vec3 LAM = vec3(0.61, 0.55, 0.465);
const vec3 WB = vec3(1.11959, 1.0, 0.91002);

/* Planck spectral radiance sampled at three wavelengths, white-balanced to 6500 K */
vec3 planck(float T){
  vec3 x = min(14388.0/(LAM*max(T, 60.0)), vec3(85.0));
  vec3 l5 = 1.0/(LAM*LAM*LAM*LAM*LAM);
  return WB*l5/(exp(x) - 1.0);
}

uvec3 pcg(uvec3 v){
  v = v*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return v;
}
float h1(ivec3 p){ return float(pcg(uvec3(p + 32768)).x)*(1.0/4294967296.0); }
float vnoise(vec3 p){
  vec3 fl = floor(p); vec3 f = p - fl; ivec3 i = ivec3(fl);
  vec3 u = f*f*(3.0 - 2.0*f);
  float a = h1(i), b = h1(i + ivec3(1,0,0)), c = h1(i + ivec3(0,1,0)), d = h1(i + ivec3(1,1,0));
  float e = h1(i + ivec3(0,0,1)), g = h1(i + ivec3(1,0,1)), h = h1(i + ivec3(0,1,1)), k = h1(i + ivec3(1,1,1));
  return mix(mix(mix(a,b,u.x), mix(c,d,u.x), u.y), mix(mix(e,g,u.x), mix(h,k,u.x), u.y), u.z);
}
float fbm(vec3 p, int oct){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++){ if (i >= oct) break; s += a*vnoise(p); p = p*2.03 + vec3(3.1, 1.7, 7.3); a *= 0.5; }
  return s;
}

/* emission line colour for a wavelength in microns */
vec3 lineRGB(float lam){
  float w = lam*1000.0;
  if (w < 380.0 || w > 750.0) return vec3(0.0);
  vec3 c;
  if (w < 440.0) c = vec3((440.0 - w)/60.0, 0.0, 1.0);
  else if (w < 490.0) c = vec3(0.0, (w - 440.0)/50.0, 1.0);
  else if (w < 510.0) c = vec3(0.0, 1.0, (510.0 - w)/20.0);
  else if (w < 580.0) c = vec3((w - 510.0)/70.0, 1.0, 0.0);
  else if (w < 645.0) c = vec3(1.0, (645.0 - w)/65.0, 0.0);
  else c = vec3(1.0, 0.0, 0.0);
  float fall = w < 420.0 ? 0.3 + 0.7*(w - 380.0)/40.0 : (w > 700.0 ? 0.3 + 0.7*(750.0 - w)/50.0 : 1.0);
  return c*c*fall;
}

/* one layer of stars on a cube-sphere grid; footprint-aware so lensing never aliases */
vec3 stars(vec3 d, float cells, float dens, uint seed, float fp, float g, float bright){
  vec3 a = abs(d); int f; vec2 uv;
  if (a.x >= a.y && a.x >= a.z){ f = d.x > 0.0 ? 0 : 1; uv = d.zy/a.x; }
  else if (a.y >= a.z){ f = d.y > 0.0 ? 2 : 3; uv = d.xz/a.y; }
  else { f = d.z > 0.0 ? 4 : 5; uv = d.xy/a.z; }
  ivec2 id = ivec2(floor((uv*0.5 + 0.5)*cells));
  uvec3 hu = pcg(uvec3(uvec2(id + 8192), uint(f) + seed*8u));
  vec3 h = vec3(hu)*(1.0/4294967296.0);
  if (h.x > dens) return vec3(0.0);
  vec3 h2 = vec3(pcg(hu ^ uvec3(0x9e3779b9u)))*(1.0/4294967296.0);
  vec2 su = ((vec2(id) + 0.15 + 0.7*h2.xy)/cells)*2.0 - 1.0;
  vec3 sd;
  if (f == 0) sd = vec3(1.0, su.y, su.x); else if (f == 1) sd = vec3(-1.0, su.y, su.x);
  else if (f == 2) sd = vec3(su.x, 1.0, su.y); else if (f == 3) sd = vec3(su.x, -1.0, su.y);
  else if (f == 4) sd = vec3(su.x, su.y, 1.0); else sd = vec3(su.x, su.y, -1.0);
  vec3 dd = d - normalize(sd);
  float a2 = dot(dd, dd);
  float s0 = 0.00055;
  float s = max(s0, fp);
  if (a2 > 20.0*s*s) return vec3(0.0);
  float m = bright*(0.004 + pow(h.y, 14.0));
  float T = 3000.0 + 8000.0*h.z*h.z + (h2.z > 0.94 ? 14000.0 : 0.0);
  float I = m*(s0*s0)/(s*s)*exp(-a2/(2.0*s*s));
  return I*planck(T*g)/planck(T).g;
}

vec3 sky(vec3 d, float g, float fp){
  vec3 c = stars(d, 46.0, 0.38, 1u, fp, g, 22.0)
         + stars(d, 130.0, 0.35, 2u, fp, g, 3.6)
         + stars(d, 330.0, 0.35, 3u, fp, g, 1.4);
  vec3 n = normalize(vec3(0.26, 0.87, -0.42));
  float lat = dot(d, n);
  vec3 gc = normalize(cross(n, vec3(0.35, 0.0, 1.0)));
  float lon = dot(d, gc);
  float band = exp(-lat*lat/(0.006 + 0.018*max(lon, 0.0)));
  float cloud = fbm(d*3.0, 4);
  float dust = fbm(d*6.0 + 13.0, 3);
  float bulge = exp(-(1.0 - lon)*4.0)*exp(-lat*lat/0.05);
  float mw = band*(0.06 + 1.4*cloud*cloud*cloud) + 0.7*bulge;
  mw *= 1.0 - 0.92*smoothstep(0.42, 0.62, dust)*exp(-lat*lat/0.006);
  c += stars(d, 620.0, 0.8*band, 4u, fp, g, 1.0);
  c += mw*0.032*planck(4800.0*g)/planck(4800.0).g;
  float g4 = min(g*g*g*g, 40.0);
  float neb = smoothstep(0.55, 0.78, fbm(d*1.8 + 5.0, 3));
  float neb2 = smoothstep(0.57, 0.8, fbm(d*2.6 + 31.0, 3));
  c += g4*(neb*(0.2 + band)*0.018*lineRGB(0.6563/g) + neb2*(0.2 + band)*0.012*lineRGB(0.5007/g));
  return c;
}

`;

const TRACE = `
uniform vec2 uRes;
uniform vec3 uPos;
uniform mat3 uBasis;
uniform float uTan, uE, uW, uTime, uTemp, uDisk, uDop, uExpo, uK;
uniform int uSteps;
uniform vec3 uProbe;

const float RIN = 3.0;
const float ROUT = 15.0;
` + LIB + `
float dnoise(float ang, float lr, float seed){
  vec3 q = vec3(cos(ang)*1.7, sin(ang)*1.7, lr*10.0 + seed*7.31);
  float n = fbm(q, 4);
  float rid = 1.0 - abs(2.0*vnoise(q*vec3(2.3, 2.3, 3.1) + 5.0) - 1.0);
  return n*0.8 + rid*rid*0.32;
}

/* thin Keplerian disk: blackbody, Doppler + gravitational shift from conserved E, L_y */
vec4 disk(vec3 p, float r, float EoE, float Ly){
  float Om = sqrt(0.5/(r*r*r));
  float ut = 1.0/sqrt(1.0 - 1.5/r);
  float den = ut*(EoE - Om*Ly);
  if (den <= 0.0) return vec4(0.0);
  float g = pow(1.0/den, uDop);
  float x = r/RIN;
  float T = uTemp*pow(x, -0.75)*pow(max(1.0 - 0.94*inversesqrt(x), 1e-4), 0.25)/0.52;
  float psi = atan(-p.z, p.x);
  float per = 36.0;
  float t1 = uTime/per, t2 = t1 + 0.5;
  float f1 = fract(t1), f2 = fract(t2);
  float lr = log(r);
  float n1 = dnoise(psi - Om*f1*per, lr, floor(t1));
  float n2 = dnoise(psi - Om*f2*per, lr, floor(t2) + 0.5);
  float w1 = 1.0 - abs(2.0*f1 - 1.0);
  float n = n1*w1 + n2*(1.0 - w1);
  float edge = smoothstep(RIN - 0.05, RIN + 0.5, r)*(1.0 - smoothstep(ROUT*0.5, ROUT, r));
  float dens = edge*(0.18 + 1.25*n*n);
  float alpha = clamp(dens*1.35, 0.0, 0.97);
  vec3 em = planck(T*g)*(0.45 + 1.1*n)*2.2;
  return vec4(em, alpha);
}

void main(){
  vec2 sp = (gl_FragCoord.xy - 0.5*uRes)/(0.5*uRes.y);
  vec3 d = normalize(uBasis*vec3(sp*uTan, 1.0));
  vec3 x = uPos;
  float r = length(x);
  vec3 rh = x/r;
  float ca = dot(d, rh);
  /* observer with specific energy e and inward speed w: conserved E/E_obs and L/E_obs of the photon */
  float EoE = uE + uW*ca;
  float Ly = -cross(x, d).y;
  vec3 v = normalize((uE*ca + uW)*rh + (d - ca*rh));
  vec3 hv = cross(x, v);
  float h2 = dot(hv, hv);
  vec3 col = vec3(0.0);
  float tr = 1.0;
  int state = EoE > 0.0 ? 0 : 2;
  vec3 acc = -1.5*h2*x/(r*r*r*r*r);
  for (int i = 0; i < 600; i++){
    if (i >= uSteps || state != 0) break;
    float dt = uK*r*(1.0 + 0.07*r)/length(v);
    vec3 xn = x + v*dt + 0.5*acc*dt*dt;
    float rn = length(xn);
    vec3 an = -1.5*h2*xn/(rn*rn*rn*rn*rn);
    v += 0.5*(acc + an)*dt;
    if (uDisk > 0.5 && x.y*xn.y < 0.0){
      vec3 ph = mix(x, xn, x.y/(x.y - xn.y));
      float rr = length(ph);
      if (rr > RIN - 0.05 && rr < ROUT){
        vec4 dc = disk(ph, rr, EoE, Ly);
        col += tr*dc.a*dc.rgb;
        tr *= 1.0 - dc.a;
        if (tr < 0.01) state = 3;
      }
    }
    x = xn; r = rn; acc = an;
    if (r < 1.0 && dot(x, v) < 0.0) state = 2;
    else if (r > 90.0 && dot(x, v) > 0.0) state = 1;
  }
  if (state == 0 && r > 1.6 && dot(x, v) > 0.0) state = 1;
  vec3 dir = normalize(v);
  float fp = 0.6*length(fwidth(dir));
  if (state == 1){
    float gs = clamp(pow(1.0/max(EoE, 1e-4), uDop), 0.0, 7.0);
    col += tr*sky(dir, gs, fp);
  }
  if (uProbe.x > 0.0){
    float q = length(sp)/uProbe.z;
    vec3 pc = planck(uProbe.y);
    pc /= max(max(pc.r, pc.g), max(pc.b, 1e-30));
    col += pc*uProbe.x*(exp(-q*q) + 0.06*exp(-q*0.6));
  }
  o = vec4(enc(col*uExpo), 1.0);
}`;

/* Three-parameter wormhole (James, von Tunzelmann, Franklin & Thorne 2015):
   ds^2 = -dt^2 + dl^2 + r(l)^2 dOmega^2. Each ray stays in a plane; trace (l, phi). */
const WORM = `
uniform vec2 uRes;
uniform mat3 uBasis;
uniform float uTan, uL, uExpo;
uniform vec3 uRh;
uniform int uSteps;
const float PI = 3.14159265;
const float WRHO = 1.0, WA = 0.05, WM = 0.28;
const vec3 PL_DIR = vec3(0.39990, 0.21995, 0.88978);
const vec3 PL_AX = vec3(0.00000, 0.96707, 0.25449);
const vec3 SUN = vec3(-0.78838, 0.57815, -0.21024);
const vec3 GAL_C = vec3(-0.61778, 0.11957, -0.77721);
const vec3 GAL_A = vec3(0.72031, 0.48251, -0.49832);
const vec3 GAL_B = vec3(-0.31543, 0.86769, 0.38422);
const vec3 NEB_DIR = vec3(0.20739, 0.82956, -0.51848);
` + LIB + `
float wr(float l, out float dr){
  float al = abs(l);
  if (al <= WA){ dr = 0.0; return WRHO; }
  float x = 2.0*(al - WA)/(PI*WM);
  dr = sign(l)*(2.0/PI)*atan(x);
  return WRHO + WM*(x*atan(x) - 0.5*log(1.0 + x*x));
}

vec3 galaxy(vec3 d){
  float cz = dot(d, GAL_C);
  if (cz < 0.9) return vec3(0.0);
  vec3 u = d - GAL_C*cz;
  vec2 q = vec2(dot(u, GAL_A), dot(u, GAL_B)/0.5)/0.17;
  float rr = length(q);
  float th = atan(q.y, q.x);
  float arms = pow(0.5 + 0.5*cos(2.0*(th - 2.6*log(rr + 0.04)) + 1.2*fbm(vec3(q*3.0, 2.0), 2)), 3.0);
  float n = fbm(vec3(q*7.0, 1.0), 3);
  float disk = exp(-rr*3.4);
  float bulge = exp(-rr*rr*70.0);
  vec3 col = disk*(0.15 + 1.4*arms*n)*vec3(0.6, 0.72, 1.0) + bulge*vec3(1.0, 0.82, 0.6)*2.2;
  col += disk*arms*smoothstep(0.66, 0.85, fbm(vec3(q*16.0, 4.0), 2))*vec3(1.0, 0.3, 0.55)*1.6;
  col *= 1.0 - 0.6*smoothstep(0.52, 0.68, fbm(vec3(q*9.0, 7.0), 2))*disk*(1.0 - bulge);
  return col*0.4;
}

/* a ringed giant lit by this universe's sun; rays from the far observer, parallax ignored */
vec4 planet(vec3 d){
  const float DP = 10.0, RP = 1.0;
  vec3 cc = PL_DIR*DP;
  float b = dot(d, cc);
  float disc = b*b - (DP*DP - RP*RP);
  float tP = disc > 0.0 ? b - sqrt(disc) : 1e9;
  float dn = dot(d, PL_AX);
  float tR = abs(dn) > 1e-6 ? dot(cc, PL_AX)/dn : 1e9;
  vec4 ring = vec4(0.0);
  if (tR > 0.0 && tR < 1e8){
    vec3 xr = d*tR;
    float rr = length(xr - cc)/RP;
    if (rr > 1.32 && rr < 2.4){
      float band = 0.55 + 0.25*sin(rr*61.0) + 0.2*sin(rr*23.0 + 1.3);
      float gap = smoothstep(0.012, 0.03, abs(rr - 1.98));
      float gap2 = smoothstep(0.004, 0.012, abs(rr - 2.22));
      float dens = band*gap*gap2*smoothstep(1.32, 1.4, rr)*(1.0 - smoothstep(2.3, 2.4, rr))*(rr < 1.6 ? 0.45 : 1.0);
      vec3 oc = xr - cc; float bb = dot(oc, SUN); float cs = dot(oc, oc) - RP*RP;
      float sh = (bb < 0.0 && bb*bb - cs > 0.0) ? 0.08 : 1.0;
      vec3 rc = mix(vec3(0.95, 0.86, 0.72), vec3(0.8, 0.7, 0.62), smoothstep(1.6, 2.3, rr))*(0.35 + 0.65*abs(dot(SUN, PL_AX)))*sh;
      ring = vec4(rc*1.15, clamp(dens*0.88, 0.0, 0.9));
    }
  }
  vec4 pc = vec4(0.0);
  if (tP < 1e8){
    vec3 x = d*tP; vec3 n = (x - cc)/RP;
    float lat = dot(n, PL_AX);
    vec3 side = normalize(cross(PL_AX, vec3(0.3, 0.1, 1.0)));
    float lon = atan(dot(n, side), dot(n, cross(PL_AX, side)));
    float bands = fbm(vec3(lat*14.0 + 0.4*fbm(vec3(lat*6.0, cos(lon)*2.0, sin(lon)*2.0), 3), 0.5, 2.0), 3);
    vec3 base = mix(vec3(0.92, 0.76, 0.55), vec3(0.62, 0.42, 0.3), smoothstep(0.3, 0.7, bands));
    base = mix(base, vec3(0.5, 0.62, 0.72), smoothstep(0.72, 0.95, abs(lat)));
    float lam = max(dot(n, SUN), 0.0);
    float tr2 = dot(cc - x, PL_AX)/dot(SUN, PL_AX);
    vec3 xs = x + SUN*tr2; float rs = length(xs - cc)/RP;
    float rsh = (tr2 > 0.0 && rs > 1.4 && rs < 2.35) ? 0.3 : 1.0;
    float rim = pow(1.0 - max(dot(n, -d), 0.0), 3.0);
    vec3 col = base*pow(lam, 0.8)*rsh*1.7 + vec3(0.45, 0.65, 1.0)*rim*0.35*smoothstep(-0.25, 0.35, dot(n, SUN));
    pc = vec4(col, 1.0);
  }
  if (tR < tP && ring.a > 0.0) return vec4(ring.rgb*ring.a + pc.rgb*pc.a*(1.0 - ring.a), ring.a + pc.a*(1.0 - ring.a));
  if (pc.a > 0.0) return vec4(pc.rgb, 1.0);
  return vec4(ring.rgb*ring.a, ring.a);
}

vec3 sky2(vec3 d, float fp){
  vec3 c = stars(d, 52.0, 0.42, 11u, fp, 1.0, 20.0) + stars(d, 150.0, 0.38, 12u, fp, 1.0, 4.0) + stars(d, 380.0, 0.4, 13u, fp, 1.0, 1.3);
  float nd = dot(d, NEB_DIR);
  if (nd > -0.05){
    float nm = smoothstep(-0.05, 0.75, nd);
    float n1 = fbm(d*3.2 + 40.0, 5);
    float rid = 1.0 - abs(2.0*fbm(d*6.5 + 7.0, 4) - 1.0); rid *= rid*rid;
    float core = smoothstep(0.45, 0.95, nd);
    float n2 = fbm(d*5.5 + 9.0, 4);
    float dust = smoothstep(0.48, 0.66, fbm(d*9.0 + 3.0, 4));
    vec3 neb = smoothstep(0.38, 0.78, n1)*(0.25 + 1.6*rid)*vec3(1.0, 0.2, 0.32)*0.045
             + smoothstep(0.42, 0.8, n2)*core*vec3(0.12, 0.62, 0.78)*0.05;
    c += neb*nm*(1.0 - 0.9*dust);
  }
  c += galaxy(d);
  float sd = 1.0 - dot(d, SUN);
  c += vec3(1.0, 0.93, 0.82)*(40.0*(1.0 - smoothstep(0.00003, 0.00006, sd)) + 0.5*exp(-sd*4000.0) + 0.04*exp(-sd*150.0));
  vec4 pl = planet(d);
  return c*(1.0 - pl.a) + pl.rgb;
}

void main(){
  vec2 sp = (gl_FragCoord.xy - 0.5*uRes)/(0.5*uRes.y);
  vec3 d = normalize(uBasis*vec3(sp*uTan, 1.0));
  vec3 e1 = uRh;
  float ca = dot(d, e1);
  vec3 t = d - ca*e1; float sa = length(t);
  vec3 e2 = sa > 1e-6 ? t/sa : normalize(cross(e1, abs(e1.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  float dr;
  float h = wr(uL, dr)*sa, l = uL, pl = ca, phi = 0.0;
  for (int i = 0; i < 600; i++){
    if (i >= uSteps) break;
    if (abs(l) > 34.0 && l*pl > 0.0) break;
    float r0 = wr(l, dr);
    float ds = 0.02 + 0.07*abs(l) + 0.02*r0;
    float a1 = h*h*dr/(r0*r0*r0);
    float lm = l + 0.5*ds*pl, plm = pl + 0.5*ds*a1;
    float drm; float rm = wr(lm, drm);
    phi += ds*h/(rm*rm);
    l += ds*plm; pl += ds*h*h*drm/(rm*rm*rm);
  }
  float rf = wr(l, dr);
  if (l*pl > 0.0) phi += asin(clamp(h/rf, 0.0, 1.0));
  vec3 n = cos(phi)*e1 + sin(phi)*e2;
  float fp = 0.6*length(fwidth(n));
  vec3 col = l > 0.0 ? sky(n, 1.0, fp) : sky2(n, fp);
  o = vec4(enc(col*uExpo), 1.0);
}`;

const DOWN = `
uniform sampler2D uT; uniform vec2 uPx; uniform float uThr; uniform int uPre;
vec3 s(vec2 p){ return dec(texture(uT, p).rgb); }
void main(){
  vec3 c = s(vUv)*4.0 + s(vUv - uPx) + s(vUv + uPx) + s(vUv + vec2(uPx.x, -uPx.y)) + s(vUv + vec2(-uPx.x, uPx.y));
  c *= 0.125;
  if (uPre == 1){ float l = max(c.r, max(c.g, c.b)); c *= max(l - uThr, 0.0)/max(l, 1e-4); c = min(c, vec3(60.0)); }
  o = vec4(enc(c), 1.0);
}`;

const UP = `
uniform sampler2D uT; uniform sampler2D uB; uniform vec2 uPx;
vec3 s(vec2 p){ return dec(texture(uT, p).rgb); }
void main(){
  vec3 c = s(vUv + vec2(-2.0*uPx.x, 0.0)) + s(vUv + vec2(2.0*uPx.x, 0.0)) + s(vUv + vec2(0.0, -2.0*uPx.y)) + s(vUv + vec2(0.0, 2.0*uPx.y))
         + 2.0*(s(vUv + vec2(-uPx.x, uPx.y)) + s(vUv + uPx) + s(vUv + vec2(uPx.x, -uPx.y)) + s(vUv - uPx));
  c /= 12.0;
  o = vec4(enc(c + dec(texture(uB, vUv).rgb)), 1.0);
}`;

const ADAPT = `
uniform sampler2D uHdr; uniform sampler2D uPrev; uniform float uRate;
void main(){
  float s = 0.0;
  for (int j = 0; j < 8; j++) for (int i = 0; i < 12; i++){
    vec2 p = 0.5 + ((vec2(float(i), float(j)) + 0.5)/vec2(12.0, 8.0) - 0.5)*0.86;
    vec3 c = dec(texture(uHdr, p).rgb);
    s += log2(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.02));
  }
  s /= 96.0;
  vec4 q = texture(uPrev, vec2(0.5));
  float prev = (q.r + q.g/255.0)*32.0 - 16.0;
  float x = (mix(prev, s, uRate) + 16.0)/32.0;
  o = vec4(floor(x*255.0)/255.0, fract(x*255.0), 0.0, 1.0);
}`;

const COMP = `
uniform sampler2D uHdr; uniform sampler2D uBloom; uniform sampler2D uPip; uniform sampler2D uAd;
uniform float uBloomK, uPipOn, uFade, uFlash, uT, uRad;
uniform vec4 uPipR; uniform vec2 uPx;
vec3 aces(vec3 x){ return clamp((x*(2.51*x + 0.03))/(x*(2.43*x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec4 aq = texture(uAd, vec2(0.5));
  float avg = exp2((aq.r + aq.g/255.0)*32.0 - 16.0);
  float ex = clamp(pow(0.05/avg, 0.9), 0.06, 1.7);
  vec3 c = (dec(texture(uHdr, vUv).rgb) + uBloomK*dec(texture(uBloom, vUv).rgb))*ex;
  vec2 q = vUv - 0.5; q.x *= uPx.x/uPx.y;
  c *= 1.0 - 0.38*smoothstep(0.3, 1.05, length(q));
  c = aces(c);
  if (uPipOn > 0.0){
    vec2 pq = (vUv - uPipR.xy)/uPipR.zw;
    vec2 hs = 0.5*uPipR.zw*uPx;
    vec2 pp = (pq - 0.5)*uPipR.zw*uPx;
    float sd = length(max(abs(pp) - hs + uRad, 0.0)) - uRad;
    float inside = 1.0 - smoothstep(-1.0, 0.5, sd);
    if (inside > 0.0){
      vec3 pc = aces(dec(texture(uPip, clamp(pq, 0.0, 1.0)).rgb)*1.15);
      c = mix(c, pc, inside*uPipOn);
    }
    c = mix(c, vec3(1.0), (1.0 - smoothstep(0.0, 1.6, abs(sd + 0.8)))*0.32*uPipOn);
  }
  c = mix(c, vec3(1.0), uFlash);
  c *= uFade;
  c = pow(c, vec3(1.0/2.2));
  float n = fract(sin(dot(gl_FragCoord.xy + fract(uT)*97.0, vec2(12.9898, 78.233)))*43758.5453);
  o = vec4(c + (n - 0.5)*(1.6/255.0), 1.0);
}`;

/* ------------------------------------------------------------------ GL plumbing */
function shader(type, src){
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
let vsObj;
function program(body){
  const p = gl.createProgram();
  gl.attachShader(p, vsObj); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, head() + body));
  gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++){ const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return {p, u};
}
function target(w, h){
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (HDR) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  return {t, f, w, h, ok};
}
function free(T){ if (T){ gl.deleteTexture(T.t); gl.deleteFramebuffer(T.f); } }

gl.getExtension('EXT_color_buffer_float');
gl.getExtension('EXT_color_buffer_half_float');
{ const probe = target(4, 4); HDR = probe.ok; free(probe); }

vsObj = shader(gl.VERTEX_SHADER, VS);
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
const vb = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, vb);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

let P;
try {
  P = {trace: program(TRACE), worm: program(WORM), down: program(DOWN), up: program(UP), comp: program(COMP), adapt: program(ADAPT)};
} catch (err) {
  console.error(err);
  $('#nogl').hidden = false; $('#nogl').querySelector('p').textContent = 'The renderer could not start on this device. ' + String(err.message || err).slice(0, 200);
  $('#intro').hidden = true; return;
}

/* ------------------------------------------------------------------ targets */
let W = 0, H = 0, dpr = 1, scale = coarse ? 0.5 : 0.75;
let RT = null;
const LV = 5;
let AD = null, adI = 0, adRate = 1;
function allocate(){
  const tw = Math.max(64, Math.round(W*scale)), th = Math.max(64, Math.round(H*scale));
  if (RT && RT.hdr.w === tw && RT.hdr.h === th) return;
  if (RT){ free(RT.hdr); free(RT.pip); RT.down.forEach(free); RT.up.forEach(free); }
  const ps = Math.max(48, Math.round(Math.min(W, H)*0.34*Math.min(1, scale*1.1)));
  RT = {hdr: target(tw, th), pip: target(ps, ps), down: [], up: []};
  let w = tw, h = th;
  for (let i = 0; i < LV; i++){ w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); RT.down.push(target(w, h)); }
  for (let i = 0; i < LV - 1; i++) RT.up.push(target(RT.down[i].w, RT.down[i].h));
  if (!AD) AD = [target(1, 1), target(1, 1)];
}
function resize(){
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth*dpr), h = Math.round(innerHeight*dpr);
  if (w !== W || h !== H){ W = cv.width = w; H = cv.height = h; RT = RT; allocate(); }
}
addEventListener('resize', resize);

/* ------------------------------------------------------------------ vector helpers */
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const mul = (a, s) => [a[0]*s, a[1]*s, a[2]*s];
const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => mul(a, 1/Math.hypot(a[0], a[1], a[2]));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a)/(b - a), 0, 1); return t*t*(3 - 2*t); };

/* ------------------------------------------------------------------ state */
let mode = 'intro';
const cam = {yaw: 0.55, pitch: 0.088, r: coarse ? 30 : 23, tr: coarse ? 30 : 23, vyaw: 0, vpitch: 0, zoom: 1};
const F = {};
let scene = 'bh', sw = null;
const WH = {yaw: 0.55, pitch: 0.088, r: coarse ? 6.5 : 5.5, tr: coarse ? 6.5 : 5.5, vyaw: 0, vpitch: 0, side: 1};
const WT = {};
const LIM = {bh: [1.2, 90], wh: [1.25, 40]};
const OC = () => scene === 'bh' ? cam : WH;
let diskT = 0, lastInput = -1e9, flash = 0, fade = 1, now = 0;
let view = null;

function orbitView(){
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), r = cam.r;
  const pos = [r*cp*Math.sin(cam.yaw), r*sp, r*cp*Math.cos(cam.yaw)];
  const fwd0 = mul(pos, -1/r);
  const right0 = norm(cross(fwd0, [0, 1, 0]));
  const up = cross(right0, fwd0);
  const f = 1 - 1/r;
  /* close in, the shadow fills the sky: aim at its edge instead of its centre */
  const t = clamp((4.5 - r)/(4.5 - 1.3), 0, 1), off = 1.25*t*t*(3 - 2*t);
  const fwd = add(mul(fwd0, Math.cos(off)), mul(right0, Math.sin(off)));
  const right = add(mul(right0, Math.cos(off)), mul(fwd0, -Math.sin(off)));
  return {pos, fwd, right, up, fwd0, right0, off, r, e: Math.sqrt(Math.max(f, 1e-6)), w: 0};
}
function whView(){
  const cp = Math.cos(WH.pitch), sp = Math.sin(WH.pitch);
  const rh = [cp*Math.sin(WH.yaw), sp, cp*Math.cos(WH.yaw)];
  const fwd = mul(rh, -WH.side);
  const right = norm(cross(fwd, [0, 1, 0]));
  return {rh, fwd, right, up: cross(right, fwd), l: WH.r*WH.side};
}
function lookBasis(Fw, Up, Rt, yaw, pitch){
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f1 = add(mul(Fw, cy), mul(Rt, sy)), right = add(mul(Rt, cy), mul(Fw, -sy));
  return {fwd: add(mul(f1, cp), mul(Up, sp)), up: add(mul(Up, cp), mul(f1, -sp)), right};
}
function tanHalf(z){
  const asp = W/H;
  return Math.max(Math.tan(30*Math.PI/180), Math.tan(27*Math.PI/180)/asp)*z;
}

/* exact radial free fall from rest at r0 (units: r_s = c = 1), cycloid parameter eta */
function etaFromTau(tau, A){
  let lo = 0, hi = Math.PI;
  for (let i = 0; i < 60; i++){ const m = 0.5*(lo + hi); if (A*(m + Math.sin(m)) < tau) lo = m; else hi = m; }
  return 0.5*(lo + hi);
}
function schwT(eta, r0){
  const q = Math.sqrt(r0 - 1), tn = Math.tan(eta/2);
  return Math.log(Math.abs((q + tn)/(q - tn))) + q*(eta + (r0/2)*(eta + Math.sin(eta)));
}
const rstar = r => r + Math.log(r - 1);

/* ------------------------------------------------------------------ narration */
const sayEl = $('#say');
const queue = []; let sayUntil = 0, sayOn = false;
function say(t, hold = 6.5, urgent = false){ if (urgent){ queue.length = 0; sayUntil = 0; sayOn = false; sayEl.classList.remove('on'); } queue.push({t, hold}); }
function tickSay(){
  if (sayOn && now > sayUntil){ sayEl.classList.remove('on'); sayOn = false; sayUntil = now + 0.9; return; }
  if (!sayOn && now > sayUntil && queue.length){
    const q = queue.shift();
    sayEl.textContent = q.t; sayEl.classList.add('on'); sayOn = true;
    sayUntil = now + (queue.length ? Math.min(q.hold, 3.4) : q.hold);
  }
}
const clearSay = () => { queue.length = 0; sayUntil = 0; sayOn = false; sayEl.classList.remove('on'); };

function lethalR(){ return Math.cbrt(C*C*rsM()*2/(9.81*100))/rsM(); }
function tidalG(r){ const rm = r*rsM(); return C*C*rsM()*2/(rm*rm*rm)/9.81; }
function fallLines(){
  return [
    {r: 12, t: 'Look at the rim of the shadow. Light from the whole sky is piling up there, bent around the hole.'},
    {r: 6, t: 'The disk’s far side rises above the shadow and hangs beneath it: its light, bent over the top and under the bottom.'},
    {r: 3, t: 'Past the innermost stable orbit. Below here, nothing can circle without engines.'},
    {r: 1.5, t: 'The photon sphere, where light itself can orbit. Some of what you see has circled the hole before reaching you.'},
    {r: 1.1, t: 'Watch the ship. Your light is stretching out; to them you are slowing, reddening, freezing.'},
    {r: 1.0, t: 'Event horizon. No wall, no flash; nothing changes where you are. But no signal you send will ever leave.', hz: true},
    {r: 0.7, t: 'Every path now ends at the singularity. It is not a place ahead of you any more. It is a moment in your future.'},
    {r: 0.3, t: 'The dark below is not a surface; it is your future. The universe you left still shines above it, and is draining away.'},
    {r: lethalR(), t: 'Tidal forces now exceed anything a human body could survive.'},
  ].filter(l => l.r < F.r0);
}

/* ------------------------------------------------------------------ modes */
function startFall(){
  if (scene !== 'bh') return;
  const v = orbitView();
  Object.assign(F, {
    r0: v.r, rh: mul(v.pos, 1/v.r), Fw: v.fwd0, Up: v.up, Rt: v.right0, base: v.off,
    tau: 0, eta: 0, r: v.r, e: v.e, w: 0, yaw: v.off, pitch: 0, tyaw: v.off, tpitch: 0, zoom: 1, user: false,
    speed: 1, paused: false, crossed: false, lines: null, blink: 0, rate: 0, abortT: 0,
  });
  F.A = Math.pow(F.r0, 1.5)/2;
  F.lines = fallLines();
  mode = 'fall';
  clearSay();
  if (tidalG(F.r0) > 50) say('At this black hole’s size, the tidal stretch here would already tear a human apart. You are a probe.', 7);
  say('Engines off. You are in free fall: weightless, and accelerating toward the dark.', 6);
  setBars(); Snd.release();
}
function startAbort(){
  if (F.crossed || mode !== 'fall') return;
  mode = 'abort'; F.abortT = 0; F.b0 = F.w/F.e;
  clearSay(); say('Engines firing. You hold position against the pull.', 4.5);
  setBars(); Snd.thrust();
}
function toOrbit(r){
  cam.r = cam.tr = clamp(r, 1.2, 90);
  cam.pitch = Math.asin(clamp(F.rh[1], -1, 1));
  cam.yaw = Math.atan2(F.rh[0], F.rh[2]);
  cam.vyaw = cam.vpitch = 0;
  mode = 'explore'; setBars();
}
function endFall(){
  mode = 'end'; flash = 1; clearSay();
  Snd.end();
  const etaH = Math.acos(2/F.r0 - 1);
  const tauH = F.A*(Math.PI - etaH - Math.sin(etaH));
  const tot = F.A*Math.PI;
  const m = MASSES[S.mass];
  const others = MASSES.map((mm, i) => i === S.mass ? '' : `${mm.name}: <span class="big">${fmtT(tauH*RS_SUN*mm.M/C)}</span>`).filter(Boolean).join(' · ');
  $('#endBody').innerHTML =
    `<p>You fell for <span class="big">${fmtT(tot*rsC())}</span> by your own clock. From the horizon to the end took <span class="big">${fmtT(tauH*rsC())}</span>.</p>` +
    `<p>The ship never saw you cross. To them you are still there: a red ember above the dark, fading forever.</p>` +
    `<p style="color:var(--dim);font-size:14px">Same fall, horizon to end, at other masses: ${others}.</p>`;
  setTimeout(() => { if (mode === 'end') $('#end').classList.add('on'); }, 1700);
  setBars();
}

function whLines(home){
  return home ? [
    {s: 3.5, t: 'Inside that sphere: every star you grew up under.'},
    {s: 0.12, t: 'The throat again. Two skies, each filling half of everything.', x: true},
    {s: -2.6, t: 'Home. Look back: the other universe has folded itself into a sphere.'},
  ] : [
    {s: 4.5, t: 'The bright ring around the sphere is our own sky, wrapped around the throat by its gravity.'},
    {s: 1.8, t: 'Everything inside the sphere is light that has crossed over from the other side.'},
    {s: 0.12, t: 'The throat. For an instant you sit between two universes, each filling half of everything.', x: true},
    {s: -1.3, t: 'Through. A ringed giant hangs ahead, in a sky that has never seen ours.'},
    {s: -3.4, t: 'Look back: the universe you came from now fits inside a sphere behind you.'},
  ];
}
function startTravel(){
  const v = whView();
  Object.assign(WT, {l: v.l, L0: Math.abs(v.l), side0: WH.side, rh: v.rh, Fw: v.fwd, Up: v.up, Rt: v.right,
    yaw: 0, pitch: 0, tyaw: 0, tpitch: 0, user: false, zoom: 1, paused: false, speed: 1, t: 0, crossed: false, arrive: false, lb: false});
  WT.lines = whLines(WH.side < 0).filter(x => x.s < WT.L0);
  mode = 'travel'; clearSay();
  say(WH.side > 0 ? 'Engines forward. Ahead is not a hole but a sphere, and inside it, the sky of another universe.' : 'Back toward the sphere. Home is inside it.', 6);
  setBars(); Snd.release();
}
function switchScene(to){
  if (to === scene || sw || mode !== 'explore') return;
  sw = {to, t: 0}; Snd.click();
}
function sayScene(){
  if (scene === 'wh') say(WH.side > 0 ? 'A wormhole. The sphere holds the light of another universe. Drag to orbit, then fly through.' : 'The other universe. The sphere is your way home.', 7);
  else say('Back at the black hole, hovering on engines.', 4);
}

/* ------------------------------------------------------------------ formatting */
function fmtT(s){
  if (!isFinite(s)) return 'never';
  const a = Math.abs(s);
  if (a < 1e-3) return (s*1e6).toFixed(a < 1e-5 ? 2 : 0) + ' µs';
  if (a < 1) return (s*1e3).toFixed(a < 0.01 ? 2 : 0) + ' ms';
  if (a < 60) return s.toFixed(a < 10 ? 2 : 1) + ' s';
  if (a < 3600) return Math.floor(s/60) + ' min ' + Math.floor(s % 60) + ' s';
  if (a < 86400) return Math.floor(s/3600) + ' h ' + Math.floor((s % 3600)/60) + ' min';
  if (a < YEAR) return (s/86400).toFixed(1) + ' days';
  const y = s/YEAR;
  if (y < 1e5) return Math.round(y).toLocaleString('en-US') + ' years';
  if (y > 1e300) return 'never';
  const ex = Math.floor(Math.log10(y));
  return (y/Math.pow(10, ex)).toFixed(1) + '×10' + sup(ex) + ' years';
}
const sup = n => String(n).split('').map(c => c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'['0123456789'.indexOf(c)]).join('');
const sci = x => { const ex = Math.floor(Math.log10(x)); return (x/Math.pow(10, ex)).toFixed(1) + '×10' + sup(ex); };
function fmtD(r){
  const km = r*rsM()/1000;
  if (km < 1) return Math.round(km*1000) + ' m';
  if (km < 1e4) return km.toFixed(km < 10 ? 2 : 0) + ' km';
  if (km < 1.5e8) return (km/1e6).toFixed(km < 1e7 ? 2 : 1) + ' million km';
  return (km/1.496e8).toFixed(1) + ' AU';
}
function fmtG(g){
  if (g < 1e-3) return sci(g) + ' g';
  if (g < 10) return g.toFixed(g < 0.1 ? 3 : 2) + ' g';
  if (g < 1e6) return Math.round(g).toLocaleString('en-US') + ' g';
  return sci(g) + ' g';
}
const fmtN = (x, d = 2) => x.toFixed(d);

/* ------------------------------------------------------------------ HUD */
const hud = $('#hud'), rowsEl = $('#hudRows'), titleEl = $('#hudTitle');
function rows(list){ rowsEl.innerHTML = list.map(([l, v]) => `<div class="row"><div class="l">${l}</div><div class="v">${v}</div></div>`).join(''); }
let hudNext = 0;
function updHud(){
  if (now < hudNext) return; hudNext = now + 0.12;
  if ((mode === 'explore' || mode === 'intro') && scene === 'wh'){
    titleEl.textContent = WH.side > 0 ? 'Our universe' : 'The other universe';
    rows([
      ['Distance from the throat', `<b>${fmtN(WH.r, 1)}</b> throat radii`],
      ['Inside the sphere', WH.side > 0 ? 'light from another universe' : 'light from home'],
      ['Around its rim', WH.side > 0 ? 'our own sky, bent by its gravity' : 'this sky, bent by its gravity'],
    ]);
  } else if (mode === 'travel'){
    titleEl.textContent = Math.abs(WT.l) < 0.15 ? 'In the throat' : (WT.l > 0 ? 'Our universe' : 'The other universe');
    rows([
      ['Distance from the throat', `<b>${fmtN(Math.abs(WT.l), 2)}</b> throat radii`],
      ['Heading', WT.side0 > 0 ? 'into the other universe' : 'home'],
      ['Sky ahead', (WT.l*WT.side0 > 0) === (Math.abs(WT.tyaw) < 2) ? (WT.side0 > 0 ? 'the other universe, through the sphere' : 'home, through the sphere') : (WT.l > 0 ? 'ours' : 'the other universe')],
    ]);
    $('#speedBtn').textContent = 'Speed ' + (WT.speed === 1 ? '1×' : WT.speed === 2 ? '2×' : '½×');
  } else if (mode === 'explore' || mode === 'intro'){
    const r = cam.r, f = 1 - 1/r;
    const thrust = 0.5/(r*r*Math.sqrt(f))*C*C/rsM()/9.81;
    titleEl.textContent = r < 1.5 ? 'Hovering inside the photon sphere' : r < 3 ? 'Hovering below the last stable orbit' : 'Hovering';
    rows([
      ['Distance from centre', `<b>${fmtN(r, r < 10 ? 2 : 1)}</b> horizon radii · ${fmtD(r)}`],
      ['Thrust to hold position', fmtG(thrust)],
      ['Your clock vs deep space', '×' + fmtN(Math.sqrt(f), 3)],
      ['Starlight overhead', 'blueshifted ×' + fmtN(1/Math.sqrt(f), 2)],
    ]);
  } else if (mode === 'fall' || mode === 'abort'){
    const r = F.r, inside = r < 1;
    titleEl.textContent = inside ? 'Inside the horizon' : mode === 'abort' ? 'Engines firing' : 'Falling';
    const tauRem = F.A*(Math.PI - F.eta - Math.sin(F.eta))*rsC();
    const tShip = inside ? Infinity : Math.sqrt(1 - 1/F.r0)*(schwT(F.eta, F.r0) + rstar(F.r0) - rstar(r))*rsC();
    const beta = inside ? null : F.w/F.e;
    const gHome = 1/(F.e + F.w);
    rows([
      ['Distance from centre', `<b>${fmtN(r, r < 2 ? 3 : 2)}</b> horizon radii · ${fmtD(r)}`],
      ['Speed past hovering observers', inside ? 'none can exist here' : fmtN(beta, 3) + ' c'],
      ['Time left on your clock', fmtT(tauRem)],
      ['Ship sees this moment', inside ? 'never' : (tShip < 1e-9 ? 'now' : 'in ' + fmtT(tShip))],
      ['Tidal stretch, head to toe', fmtG(tidalG(r))],
      ['Signals from home', (gHome < 1 ? 'redshifted ×' : 'blueshifted ×') + fmtN(gHome, gHome < 0.1 ? 3 : 2)],
    ]);
    $('#pipV').textContent = inside ? 'Your light never reaches it' : (tShip < 1e-9 ? 'Sees you now' : 'Sees this moment in ' + fmtT(tShip));
    const warp = F.rate*rsC();
    $('#speedBtn').textContent = (F.speed === 1 ? '1×' : F.speed === 2 ? '2×' : '½×') + ' · time ' + (warp >= 1 ? '×' + (warp < 100 ? warp.toFixed(1) : Math.round(warp).toLocaleString('en-US')) : '×' + warp.toPrecision(2));
  }
}

/* ------------------------------------------------------------------ bars */
function setBars(){
  const ex = mode === 'explore', fa = mode === 'fall' || mode === 'abort', tv = mode === 'travel';
  document.body.classList.toggle('ex', ex);
  $('#fallBtn').textContent = scene === 'bh' ? 'Cut engines and fall' : (WH.side > 0 ? 'Fly through' : 'Fly home');
  document.querySelectorAll('#segScene button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === scene)));
  $('#barExplore').classList.toggle('off', !ex);
  $('#barExplore').hidden = !ex;
  $('#barFall').hidden = !(fa || tv); $('#barFall').classList.toggle('off', !(fa || tv));
  if (!ex) $('#hint').classList.add('off');
  hud.classList.toggle('off', !(ex || fa || tv)); $('#shade').style.opacity = (ex || fa || tv) ? 1 : 0;
  $('#pip').classList.toggle('off', !fa);
  const ab = $('#abortBtn');
  ab.hidden = tv;
  ab.disabled = F.crossed || mode === 'abort';
  ab.textContent = F.crossed ? 'No way back' : 'Fire engines';
  const T = tv ? WT : F;
  $('#pauseBtn').textContent = T.paused ? 'Resume' : 'Pause';
  $('#lookBtn').textContent = Math.abs(T.tyaw) > 2 ? 'Look ahead' : 'Look back';
}

/* ------------------------------------------------------------------ input */
const ptrs = new Map(); let pinch = 0, dragV = [0, 0], lastMove = 0;
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  lastInput = now; dragV = [0, 0];
  if (ptrs.size === 2){ const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0]-b[0], a[1]-b[1]); }
  $('#hint').classList.add('off');
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const p = ptrs.get(e.pointerId); const dx = e.clientX - p[0], dy = e.clientY - p[1];
  ptrs.set(e.pointerId, [e.clientX, e.clientY]); lastInput = now;
  if (ptrs.size === 1){
    const k = 2.6/Math.max(innerHeight, 1);
    if (mode === 'explore' || mode === 'intro'){
      const oc = OC(); oc.yaw -= dx*k; oc.pitch = clamp(oc.pitch + dy*k, -1.45, 1.45);
      const t = performance.now()/1000, dtm = Math.max(t - lastMove, 1/120); lastMove = t;
      dragV = [-dx*k/dtm, dy*k/dtm];
    } else if (mode === 'fall' || mode === 'end'){
      F.user = true; F.tyaw -= dx*k*F.zoom; F.tpitch = clamp(F.tpitch + dy*k*F.zoom, -1.5, 1.5);
    } else if (mode === 'travel'){
      WT.user = true; WT.tyaw -= dx*k*WT.zoom; WT.tpitch = clamp(WT.tpitch + dy*k*WT.zoom, -1.5, 1.5);
    }
  } else if (ptrs.size === 2){
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0]-b[0], a[1]-b[1]);
    if (pinch > 0){
      const k = pinch/d;
      if (mode === 'explore'){ const oc = OC(), L = LIM[scene]; oc.tr = clamp(oc.tr*k, L[0], L[1]); }
      else if (mode === 'travel') WT.zoom = clamp(WT.zoom*k, 0.3, 1.6);
      else if (F.zoom) F.zoom = clamp(F.zoom*k, 0.3, 1.6);
    }
    pinch = d;
  }
});
const up = e => {
  ptrs.delete(e.pointerId); pinch = 0;
  if (ptrs.size === 0 && (mode === 'explore' || mode === 'intro') && performance.now()/1000 - lastMove < 0.08){ const oc = OC(); oc.vyaw = dragV[0]; oc.vpitch = dragV[1]; }
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => {
  e.preventDefault(); lastInput = now;
  const k = Math.exp(clamp(e.deltaY, -120, 120)*0.0015);
  if (mode === 'explore'){ const oc = OC(), L = LIM[scene]; oc.tr = clamp(oc.tr*k, L[0], L[1]); }
  else if (mode === 'travel') WT.zoom = clamp(WT.zoom*k, 0.3, 1.6);
  else if (mode === 'fall' || mode === 'abort') F.zoom = clamp(F.zoom*k, 0.3, 1.6);
}, {passive: false});
cv.addEventListener('dblclick', () => { if (mode === 'travel'){ WT.user = false; WT.tpitch = 0; WT.zoom = 1; setBars(); return; } if (F.r0){ F.user = false; F.tpitch = 0; F.zoom = 1; setBars(); } });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'Escape') closeSheets();
  if (e.key === ' '){ e.preventDefault(); if (mode === 'explore') (scene === 'bh' ? startFall : startTravel)(); else if (mode === 'fall' || mode === 'travel'){ const T = mode === 'travel' ? WT : F; T.paused = !T.paused; setBars(); } }
});

$('#fallBtn').onclick = () => { if (mode === 'explore') (scene === 'bh' ? startFall : startTravel)(); };
const TT = () => mode === 'travel' ? WT : F;
$('#pauseBtn').onclick = () => { const T = TT(); T.paused = !T.paused; setBars(); Snd.click(); };
$('#speedBtn').onclick = () => { const T = TT(); T.speed = T.speed === 1 ? 2 : T.speed === 2 ? 0.5 : 1; hudNext = 0; Snd.click(); };
$('#lookBtn').onclick = () => {
  if (mode === 'travel'){ WT.user = true; WT.tyaw = Math.abs(WT.tyaw) > 2 ? 0 : Math.PI; WT.tpitch = 0; }
  else { F.user = true; F.tyaw = Math.abs(F.tyaw) > 2 ? 1.25*(F.r < 3 ? 1 : 0) : Math.PI; F.tpitch = 0; }
  setBars(); Snd.click();
};
$('#segScene').addEventListener('click', e => { const b = e.target.closest('button'); if (b) switchScene(b.dataset.s); });
$('#abortBtn').onclick = startAbort;
$('#againBtn').onclick = () => { $('#end').classList.remove('on'); F.rh && toOrbit(F.r0); fade = 1; setTimeout(startFall, 350); };
$('#orbitBtn').onclick = () => { $('#end').classList.remove('on'); toOrbit(F.r0 || 23); fade = 1; Snd.resume(); };

/* ------------------------------------------------------------------ sheets & settings */
function closeSheets(){ document.querySelectorAll('.sheet').forEach(s => s.classList.remove('open')); }
$('#infoBtn').onclick = () => { $('#infoBH').hidden = scene !== 'bh'; $('#infoWH').hidden = scene !== 'wh'; const o = $('#info').classList.contains('open'); closeSheets(); if (!o) $('#info').classList.add('open'); };
$('#setBtn').onclick = () => { const o = $('#settings').classList.contains('open'); closeSheets(); if (!o) $('#settings').classList.add('open'); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheets);
cv.addEventListener('pointerdown', closeSheets);

$('#segMass').innerHTML = MASSES.map((m, i) => `<button data-v="${i}">${m.name}<small>${m.sub}</small></button>`).join('');
function seg(id, key, parse){
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(parse(b.dataset.v) === S[key])));
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S[key] = parse(b.dataset.v); save(); paint(); hudNext = 0; applySettings();
  });
  paint();
}
seg('#segMass', 'mass', Number); seg('#segDop', 'dop', Number); seg('#segDisk', 'disk', Number);
seg('#segQ', 'q', String); seg('#segSnd', 'snd', Number);
const tEl = $('#temp'); tEl.value = S.temp;
const paintT = () => $('#tempV').textContent = Math.round(S.temp).toLocaleString('en-US') + ' K';
paintT();
tEl.addEventListener('input', () => { S.temp = Number(tEl.value); paintT(); save(); });
function applySettings(){
  if (S.q === 'high') scale = 1; else if (S.q === 'low') scale = Math.min(scale, 0.45);
  Snd.mute(!S.snd);
  if (F.r0 && mode === 'fall') F.lines = fallLines().filter(l => l.r < F.r);
}

/* ------------------------------------------------------------------ sound */
const Snd = (() => {
  let ctx = null, master, wet, drone, droneF, pad = [], padG, rumbleG, rumbleF, tideG, beat = 0, on = false;
  function noiseBuf(sec, brown){
    const b = ctx.createBuffer(1, ctx.sampleRate*sec, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++){ const w = Math.random()*2 - 1; if (brown){ last = (last + 0.02*w)/1.02; d[i] = last*3.5; } else d[i] = w; }
    return b;
  }
  function verb(sec){
    const len = Math.floor(ctx.sampleRate*sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++){ const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random()*2 - 1)*Math.pow(1 - i/len, 3.2); }
    const n = ctx.createConvolver(); n.buffer = b; return n;
  }
  function init(){
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
    master = ctx.createGain(); master.gain.value = 0;
    master.connect(comp); comp.connect(ctx.destination);
    const rv = verb(5.5); wet = ctx.createGain(); wet.gain.value = 0.55; wet.connect(rv); rv.connect(master);
    droneF = ctx.createBiquadFilter(); droneF.type = 'lowpass'; droneF.frequency.value = 260; droneF.Q.value = 0.8;
    drone = ctx.createGain(); drone.gain.value = 0.07; droneF.connect(drone); drone.connect(master); drone.connect(wet);
    [41.2, 41.5, 61.7, 82.4, 123.3].forEach((f, i) => { const o = ctx.createOscillator(); o.type = i % 2 ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.detune.value = (i - 2)*4; o.connect(droneF); o.start(); });
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.05; lg.gain.value = 90; lfo.connect(lg); lg.connect(droneF.frequency); lfo.start();
    padG = ctx.createGain(); padG.gain.value = 0.022; padG.connect(wet); padG.connect(master);
    [329.6, 493.9, 659.3, 987.8, 1318.5].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.createOscillator(), tg = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f; g.gain.value = 0.5/(1 + i*0.6);
      t.frequency.value = 0.07 + i*0.031; tg.gain.value = 0.35/(1 + i*0.6); t.connect(tg); tg.connect(g.gain); t.start();
      o.connect(g); g.connect(padG); o.start(); pad.push({o, f});
    });
    const rb = ctx.createBufferSource(); rb.buffer = noiseBuf(6, true); rb.loop = true;
    rumbleF = ctx.createBiquadFilter(); rumbleF.type = 'lowpass'; rumbleF.frequency.value = 140;
    rumbleG = ctx.createGain(); rumbleG.gain.value = 0; rb.connect(rumbleF); rumbleF.connect(rumbleG); rumbleG.connect(master); rb.start();
    const tb = ctx.createBufferSource(); tb.buffer = noiseBuf(4, false); tb.loop = true;
    const tf = ctx.createBiquadFilter(); tf.type = 'bandpass'; tf.frequency.value = 900; tf.Q.value = 6;
    tideG = ctx.createGain(); tideG.gain.value = 0; tb.connect(tf); tf.connect(tideG); tideG.connect(wet); tb.start();
    on = true;
    master.gain.setTargetAtTime(S.snd ? 0.9 : 0, ctx.currentTime, 1.2);
  }
  function ping(freq, amp){
    const t = ctx.currentTime, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o2.type = 'sine'; o.frequency.value = freq; o2.frequency.value = freq*2.756;
    const g2 = ctx.createGain(); g2.gain.value = 0.18;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master); g.connect(wet);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.start(t); o2.start(t); o.stop(t + 1.7); o2.stop(t + 1.7);
  }
  function boom(f0, f1, dur, amp){
    if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); g.connect(wet); o.start(t); o.stop(t + dur + 0.1);
  }
  return {
    init,
    mute(m){ if (ctx) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.3); },
    resume(){ if (ctx && ctx.state !== 'running') ctx.resume(); if (ctx) master.gain.setTargetAtTime(S.snd ? 0.9 : 0, ctx.currentTime, 1.5); },
    click(){ if (ctx && S.snd) ping(1800, 0.03); },
    hidden(h){ if (!ctx) return; if (h) ctx.suspend(); else ctx.resume(); },
    release(){ boom(90, 38, 2.5, 0.22); },
    thrust(){ boom(55, 80, 1.6, 0.25); },
    horizon(){ boom(70, 22, 7, 0.55); boom(140, 30, 4, 0.12); },
    throat(){ if (!ctx || !S.snd) return; boom(90, 45, 4, 0.25); [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => setTimeout(() => ping(f, 0.07), i*120)); },
    end(){ if (!ctx) return; boom(200, 18, 5, 0.45); master.gain.setTargetAtTime(0, ctx.currentTime + 0.6, 1.4); },
    update(dt, p){
      if (!on || !S.snd) return;
      const t = ctx.currentTime;
      const gh = clamp(p.gHome, 0.02, 6);
      pad.forEach(x => x.o.frequency.setTargetAtTime(x.f*gh*(p.pm || 1), t, 0.25));
      padG.gain.setTargetAtTime(0.022*Math.min(1, gh*gh)*(p.end ? 0 : 1), t, 0.4);
      droneF.frequency.setTargetAtTime(160 + 700/Math.max(p.r, 0.3), t, 0.5);
      drone.gain.setTargetAtTime(0.06 + 0.08*Math.min(1, 2/p.r), t, 0.5);
      rumbleG.gain.setTargetAtTime(Math.min(0.5, 0.9/Math.max(p.r, 0.25) - 0.04)*(p.fall ? 1 : 0.4), t, 0.3);
      rumbleF.frequency.setTargetAtTime(90 + 200*Math.min(1, 1/p.r), t, 0.3);
      tideG.gain.setTargetAtTime(clamp(Math.log10(Math.max(p.tide, 1e-9)) + 1, 0, 3)*0.05, t, 0.3);
      beat += dt*0.5*gh;
      if (beat >= 1){ beat -= Math.floor(beat); ping(clamp(523.25*gh, 30, 9000), 0.09*Math.min(1, Math.sqrt(gh))); }
    },
  };
})();
document.addEventListener('visibilitychange', () => Snd.hidden(document.hidden));

/* ------------------------------------------------------------------ render */
let pipRect = [0, 0, 0, 0], pipOn = 0;
function trace(T, v, basis, tan, e, w, probe){
  const p = P.trace, u = p.u;
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.viewport(0, 0, T.w, T.h);
  gl.useProgram(p.p);
  gl.uniform2f(u.uRes, T.w, T.h);
  gl.uniform3fv(u.uPos, v);
  gl.uniformMatrix3fv(u.uBasis, false, new Float32Array([...basis.right, ...basis.up, ...basis.fwd]));
  gl.uniform1f(u.uTan, tan); gl.uniform1f(u.uE, e); gl.uniform1f(u.uW, w);
  gl.uniform1f(u.uTime, diskT); gl.uniform1f(u.uTemp, S.temp); gl.uniform1f(u.uDisk, S.disk);
  gl.uniform1f(u.uDop, S.dop); gl.uniform1f(u.uExpo, 2.6);
  const q = QUAL[S.q] || QUAL.auto;
  gl.uniform1i(u.uSteps, q.steps); gl.uniform1f(u.uK, q.k);
  gl.uniform3fv(u.uProbe, probe || [0, 1000, 0.05]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function traceWH(T, v){
  const p = P.worm, u = p.u;
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.viewport(0, 0, T.w, T.h);
  gl.useProgram(p.p);
  gl.uniform2f(u.uRes, T.w, T.h);
  gl.uniformMatrix3fv(u.uBasis, false, new Float32Array([...v.right, ...v.up, ...v.fwd]));
  gl.uniform1f(u.uTan, v.tan); gl.uniform1f(u.uL, v.l); gl.uniform1f(u.uExpo, 2.6);
  gl.uniform3fv(u.uRh, v.rh);
  gl.uniform1i(u.uSteps, (QUAL[S.q] || QUAL.auto).steps);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function pass(prog, T, bind){
  gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.f : null);
  gl.viewport(0, 0, T ? T.w : W, T ? T.h : H);
  gl.useProgram(prog.p); bind(prog.u); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function tex(unit, t, loc){ gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); }

function render(main, pip){
  if (main.wh) traceWH(RT.hdr, main); else trace(RT.hdr, main.pos, main, main.tan, main.e, main.w, null);
  if (pip) trace(RT.pip, pip.pos, pip, pip.tan, pip.e, pip.w, pip.probe);
  let src = RT.hdr;
  RT.down.forEach((D, i) => {
    pass(P.down, D, u => { tex(0, src.t, u.uT); gl.uniform2f(u.uPx, 0.5/src.w, 0.5/src.h); gl.uniform1f(u.uThr, 0.9); gl.uniform1i(u.uPre, i === 0 ? 1 : 0); });
    src = D;
  });
  for (let i = LV - 2; i >= 0; i--){
    const s = i === LV - 2 ? RT.down[LV - 1] : RT.up[i + 1];
    pass(P.up, RT.up[i], u => { tex(0, s.t, u.uT); tex(1, RT.down[i].t, u.uB); gl.uniform2f(u.uPx, 0.5/s.w, 0.5/s.h); });
  }
  const prev = AD[adI], next = AD[1 - adI]; adI = 1 - adI;
  pass(P.adapt, next, u => { tex(0, RT.hdr.t, u.uHdr); tex(1, prev.t, u.uPrev); gl.uniform1f(u.uRate, adRate); });
  pass(P.comp, null, u => {
    tex(0, RT.hdr.t, u.uHdr); tex(1, RT.up[0].t, u.uBloom); tex(2, RT.pip.t, u.uPip); tex(3, next.t, u.uAd);
    gl.uniform1f(u.uBloomK, 0.22); gl.uniform1f(u.uPipOn, pipOn); gl.uniform1f(u.uFade, fade); gl.uniform1f(u.uFlash, flash);
    gl.uniform1f(u.uT, now); gl.uniform1f(u.uRad, 14*dpr);
    gl.uniform4fv(u.uPipR, pipRect); gl.uniform2f(u.uPx, W, H);
  });
}

/* ------------------------------------------------------------------ main loop */
let last = performance.now(), ema = 16, adaptT = 0, started = false;
function frame(ts){
  requestAnimationFrame(frame);
  const dt = Math.min((ts - last)/1000, 0.05); last = ts; now += dt;
  ema += ((dt*1000) - ema)*0.05;
  /* adaptive resolution */
  adaptT += dt;
  const q = QUAL[S.q] || QUAL.auto;
  if (S.q !== 'high' && adaptT > 1.2 && started){
    adaptT = 0;
    const max = coarse ? Math.min(q.max, 0.75) : q.max;
    if (ema > 23 && scale > 0.3){ scale = Math.max(0.3, scale*0.86); allocate(); }
    else if (ema < 17.5 && scale < max){ scale = Math.min(max, scale*1.07); allocate(); }
  }
  diskT += dt*2.2;
  if (sw){
    sw.t += dt;
    if (sw.t < 0.45) fade = 1 - sw.t/0.45;
    else {
      if (scene !== sw.to){ scene = sw.to; clearSay(); setBars(); hudNext = 0; sayScene(); }
      fade = Math.min(1, (sw.t - 0.45)/0.6);
      if (sw.t > 1.05){ fade = 1; sw = null; }
    }
  }
  adRate = started ? 1 - Math.exp(-dt*1.6) : 1;
  let main, pip = null, sndP;
  if (mode === 'intro' || mode === 'explore'){
    const oc = OC();
    if (ptrs.size === 0){
      oc.vyaw *= Math.pow(0.04, dt); oc.vpitch *= Math.pow(0.04, dt);
      oc.yaw += oc.vyaw*dt; oc.pitch = clamp(oc.pitch + oc.vpitch*dt, -1.45, 1.45);
      if (!reduced && now - lastInput > 4) oc.yaw += 0.025*dt*Math.min(1, (now - lastInput - 4)/3);
    }
    oc.r += (oc.tr - oc.r)*(1 - Math.pow(0.002, dt));
    if (scene === 'bh'){
      const v = orbitView();
      main = {...v, tan: tanHalf(1)};
      sndP = {gHome: 1/v.e, r: v.r, tide: 0, fall: false};
    } else {
      main = {...whView(), tan: tanHalf(1), wh: true};
      sndP = {gHome: 1, r: WH.r*0.8 + 0.5, tide: 0, fall: false, pm: WH.side > 0 ? 1 : 1.335};
    }
    pipOn = Math.max(0, pipOn - dt*2);
  } else if (mode === 'travel'){
    const T = WT, tgt = -T.side0*T.L0;
    if (!T.paused) T.t += dt;
    const rem = Math.abs(T.l - tgt);
    const v = (0.3 + 0.14*Math.abs(T.l))*Math.min(1, 0.12 + T.t/2.5)*Math.min(1, 0.08 + rem/2.2)*T.speed*(1 - 0.5*Math.exp(-T.l*T.l/0.15));
    if (!T.paused && !T.arrive) T.l -= T.side0*Math.min(v*dt, rem);
    const s = T.l*T.side0;
    if (!T.crossed && s < 0){ T.crossed = true; Snd.throat(); hudNext = 0; }
    T.lines = T.lines.filter(x => { if (s <= x.s){ say(x.t, 6.5, !!x.x); return false; } return true; });
    if (!T.user && !T.arrive) T.tyaw = Math.PI*ss(2.8, T.L0 - 0.5, -s);
    if (!T.arrive && (rem < 0.02 || s <= -T.L0 + 0.02)){ T.arrive = true; T.l = tgt; }
    if (T.arrive){
      T.tyaw = Math.PI + 2*Math.PI*Math.round((T.yaw - Math.PI)/(2*Math.PI)); T.tpitch = 0; T.zoom += (1 - T.zoom)*Math.min(1, dt*3);
      if (Math.abs(T.yaw - T.tyaw) < 0.03 && Math.abs(T.pitch) < 0.03){
        WH.side = -T.side0; WH.r = WH.tr = T.L0; WH.vyaw = WH.vpitch = 0;
        mode = 'explore'; setBars(); hudNext = 0;
        say(WH.side < 0 ? 'The other universe. Drag to look around. The sphere is your way home.' : 'Home again, under the stars you know.', 7);
      }
    }
    if ((Math.abs(T.tyaw) > 2) !== T.lb){ T.lb = Math.abs(T.tyaw) > 2; setBars(); }
    T.yaw += (T.tyaw - T.yaw)*(1 - Math.pow(T.arrive ? 0.002 : 0.03, dt));
    T.pitch += (T.tpitch - T.pitch)*(1 - Math.pow(T.arrive ? 0.002 : 0.03, dt));
    const b = lookBasis(T.Fw, T.Up, T.Rt, T.yaw, T.pitch);
    main = {...b, rh: T.rh, l: T.l, tan: tanHalf(T.zoom), wh: true};
    const k = ss(0.6, -0.6, s);
    sndP = {gHome: 1, r: Math.abs(T.l)*0.8 + 0.35, tide: 0, fall: true, pm: T.side0 > 0 ? 1 + 0.335*k : 1.335 - 0.335*k};
    pipOn = Math.max(0, pipOn - dt*2);
  } else {
    if (mode === 'fall'){
      const r = F.r;
      let rate = 0.11*F.speed*r/Math.max(F.w, 0.12);
      rate *= 1 - 0.6*Math.exp(-Math.pow((r - 1)/0.16, 2));
      F.rate = rate;
      if (!F.paused) F.tau += rate*dt;
      F.eta = etaFromTau(Math.min(F.tau, F.A*Math.PI), F.A);
      F.r = Math.max(F.r0/2*(1 + Math.cos(F.eta)), 1e-5);
      F.e = Math.sqrt(1 - 1/F.r0);
      F.w = Math.sqrt(Math.max(1/F.r - 1/F.r0, 0));
      if (!F.crossed && F.r < 1){ F.crossed = true; Snd.horizon(); setBars(); }
      if ((Math.abs(F.tyaw) > 2) !== F.lb){ F.lb = Math.abs(F.tyaw) > 2; setBars(); }
      F.lines = F.lines.filter(l => { if (F.r <= l.r){ say(l.t, l.hz ? 8 : 6.5, !!l.hz); return false; } return true; });
      if (F.r < 0.006) endFall();
    } else if (mode === 'abort'){
      F.abortT += dt;
      const k = clamp(F.abortT/1.4, 0, 1), s = k*k*(3 - 2*k);
      const beta = F.b0*(1 - s), f = 1 - 1/F.r;
      F.e = Math.sqrt(f)/Math.sqrt(1 - beta*beta); F.w = F.e*beta;
      F.tyaw *= 1 - s*0.3; F.tpitch *= 1 - s*0.3; F.zoom += (1 - F.zoom)*s*0.3;
      if (k >= 1){ F.tyaw = F.tpitch = 0; toOrbit(F.r); }
    }
    if (mode === 'end'){ flash = Math.max(0, flash - dt*0.9); fade = Math.max(0, fade - dt*0.45); }
    const ss = (a, b, x) => { const t = clamp((x - a)/(b - a), 0, 1); return t*t*(3 - 2*t); };
    if (!F.user && mode === 'fall') F.tyaw = Math.max(F.base, 1.25*ss(3.2, 0.9, F.r));
    const lens = 1 + 0.75*ss(4, 1.0, F.r);
    F.yaw += (F.tyaw - F.yaw)*(1 - Math.pow(0.02, dt));
    F.pitch += (F.tpitch - F.pitch)*(1 - Math.pow(0.02, dt));
    const b = lookBasis(F.Fw, F.Up, F.Rt, F.yaw, F.pitch);
    main = {...b, pos: mul(F.rh, F.r), r: F.r, e: F.e, w: F.w, tan: tanHalf(F.zoom*lens)};
    if (mode !== 'explore'){
      /* the ship hovers where you let go, looking straight down at you */
      const e0 = Math.sqrt(1 - 1/F.r0);
      const g = F.crossed ? 0 : Math.max(0, (F.e - F.w)/e0);
      F.blink += dt*1.3*g;
      const bl = (F.blink % 1) < 0.16 ? 1 : 0.25;
      const I = 5*g*g*bl*8/(8 + F.r0 - F.r);
      pip = {pos: mul(F.rh, F.r0), fwd: F.Fw, up: F.Up, right: F.Rt, e: e0, w: 0, tan: Math.tan(20*Math.PI/180),
             probe: [I, 6500*Math.max(g, 0.02), 0.03 + 0.04*g]};
      pipOn = Math.min(1, pipOn + dt*1.5);
    }
    sndP = {gHome: 1/(F.e + F.w), r: Math.max(F.r, 0.02), tide: tidalG(F.r), fall: true, end: mode === 'end'};
  }
  if (pipOn > 0){
    const rc = $('#pip').getBoundingClientRect();
    pipRect = [rc.left/innerWidth, 1 - rc.bottom/innerHeight, rc.width/innerWidth, rc.height/innerHeight];
  }
  if (!pip && pipOn > 0 && F.r0 && scene === 'bh'){
    const e0 = Math.sqrt(1 - 1/F.r0);
    pip = {pos: mul(F.rh, F.r0), fwd: F.Fw, up: F.Up, right: F.Rt, e: e0, w: 0, tan: Math.tan(20*Math.PI/180), probe: null};
  }
  render(main, pipOn > 0 ? pip : null);
  updHud(); tickSay();
  Snd.update(dt, sndP);
  if (!started){ started = true; $('#loading').textContent = ''; }
}

resize();
requestAnimationFrame(t => { last = t; frame(t); });

$('#enter').onclick = () => {
  Snd.init(); Snd.resume();
  $('#intro').classList.add('gone');
  mode = 'explore'; lastInput = -1e9; setBars();
  $('#hint').classList.remove('off');
  setTimeout(() => $('#hint').classList.add('off'), 7000);
  say('Hovering on engines, a safe distance out. Drag to orbit. When you are ready, let go.', 6);
};
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); $('#nogl').hidden = false; $('#nogl').querySelector('p').textContent = 'The graphics context was lost. Reload the page to continue.'; });
/* test hook, only when served locally */
if (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__ll = {get mode(){ return mode; }, get scene(){ return scene; }, switchScene, startTravel, WH, WT, startFall, F, cam, setT: t => { now = t; }, fps: () => ema, scale: () => scale};
})();
