// The Twolocks mark as a solid piece of glass with a steel core. Loaded after first paint, desktop only.
import { WebGLRenderer, Scene, PerspectiveCamera, ExtrudeGeometry, SphereGeometry, Mesh, Group, ShaderMaterial, Shape, Path, DoubleSide } from "three";

const VERT = `varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position,1.); vP = p.xyz; gl_Position = projectionMatrix * p; }`;
// a small studio: two soft strips above, one low warm strip, dark elsewhere
const ENV = `float strip(float x,float c,float w){ return smoothstep(w,w*.25,abs(x-c)); }
vec3 env(vec3 r){ float top = strip(r.y,.72,.2)*smoothstep(-.9,.3,r.x); float side = strip(r.x,-.82,.13)*smoothstep(-.7,.5,r.y); float low = strip(r.y,-.7,.16)*smoothstep(-.2,.9,r.x);
return vec3(.96,.95,.93)*(top*1.25+side*.95) + vec3(1.,.48,.18)*low*.95 + vec3(.92,.94,1.)*strip(r.x,.8,.09)*smoothstep(-.8,.2,r.y)*.7 + vec3(.05) + vec3(.13,.125,.12)*smoothstep(-.6,1.,r.y); }`;
const GLASS = `varying vec3 vN; varying vec3 vP; ${ENV}
void main(){ vec3 v = normalize(-vP); vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n; float f = pow(1.-max(dot(n,v),0.),2.2);
vec3 a = env(reflect(-v,n)); vec3 b = env(refract(-v,n,.72)); vec3 c = a*(.62+.8*f) + b*.34 + vec3(.55,.53,.5)*pow(f,1.4); float l = max(c.r,max(c.g,c.b)); gl_FragColor = vec4(c, clamp(l*1.05+f*.3+.12,0.,1.)); }`;
const STEEL = `varying vec3 vN; varying vec3 vP; ${ENV}
void main(){ vec3 v = normalize(-vP); vec3 n = normalize(vN); float f = pow(1.-max(dot(n,v),0.),3.); gl_FragColor = vec4(env(reflect(-v,n))*1.05 + vec3(.10,.095,.09) + vec3(.4)*f, 1.); }`;

/** A ring segment of the mark, radii 30 to 42 in a 100-unit box, y up. */
function arc(a0, a1, dx = 0, dy = 0) {
  const s = new Shape(), d = Math.PI / 180;
  s.absarc(dx, dy, 42, a0 * d, a1 * d, false); s.absarc(dx, dy, 30, a1 * d, a0 * d, true); s.closePath();
  return s;
}
export function mount(box, hero) {
  const r = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  if (!r.getContext()) return false;
  const scene = new Scene(), cam = new PerspectiveCamera(28, 1, 1, 1000), mark = new Group();
  cam.position.z = 214;
  const glass = new ShaderMaterial({ vertexShader: VERT, fragmentShader: GLASS, transparent: true, side: DoubleSide, depthWrite: false });
  const opt = { depth: 12, bevelEnabled: true, bevelSize: 2.2, bevelThickness: 2.6, bevelSegments: 8, curveSegments: 72 };
  for (const s of [arc(70, 340), arc(38, 56, 5, 5), arc(6, 24, 5, 5)]) { const g = new ExtrudeGeometry(s, opt); g.translate(0, 0, -6); mark.add(new Mesh(g, glass)); }
  mark.add(new Mesh(new SphereGeometry(14.5, 64, 48), new ShaderMaterial({ vertexShader: VERT, fragmentShader: STEEL })));
  scene.add(mark);
  const fit = () => { const n = box.clientWidth; r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.setSize(n, n, false); };
  fit(); addEventListener("resize", fit); box.appendChild(r.domElement);
  let tx = 0, ty = 0, seen = true, last = 0, raf = 0;
  hero.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; tx = e.clientX / innerWidth - 0.6; ty = e.clientY / innerHeight - 0.45; });
  const loop = (t) => {
    raf = 0; if (!seen || document.hidden) return;
    if (t - last > 32) { last = t; const s = t / 1000; mark.rotation.y += (-0.38 + Math.sin(s * 0.35) * 0.22 + tx * 0.7 - mark.rotation.y) * 0.06; mark.rotation.x += (0.2 + Math.cos(s * 0.28) * 0.08 + ty * 0.5 - mark.rotation.x) * 0.06; r.render(scene, cam); }
    raf = requestAnimationFrame(loop);
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(loop); };
  mark.rotation.set(0.2, -0.38, 0); r.render(scene, cam); wake();
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(hero);
  document.addEventListener("visibilitychange", wake);
  return true;
}
