/**
 * Draws the state of `EffectSystem` with three.js: ONE `Points` object for every particle (one draw call, shapes are
 * drawn in the fragment shader), one soft aura plane behind the character, a few rings, a protective dome and thin
 * holographic rings. Everything uses plain alpha blending (visible on the light background of the app) and is released
 * in `dispose()`.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Line,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { EffectCommand } from './VinniAnimationTypes.ts';
import { EffectSystem, TIER_BUDGET, hexToRgb, type EffectContext, type EffectSettings } from './VinniEffectSystem.ts';
import type { VinniScene } from './VinniScene.ts';

const POINT_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aShape;
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
uniform float uScale;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aAlpha > 0.003 ? aSize * uScale / -mv.z : 0.0;
  gl_Position = projectionMatrix * mv;
}`;

const POINT_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
float mask(vec2 p, float id) {
  if (id < 0.5) return smoothstep(1.0, 0.15, length(p));
  if (id < 1.5) {
    vec2 q = vec2(p.x, p.y + 0.12) * 1.25;
    float v = pow(q.x * q.x + q.y * q.y - 1.0, 3.0) - q.x * q.x * q.y * q.y * q.y;
    return smoothstep(0.1, -0.03, v);
  }
  if (id < 2.5) return smoothstep(1.05, 0.7, pow(abs(p.x), 0.6) + pow(abs(p.y), 0.6));
  if (id < 3.5) {
    float cross = max(smoothstep(0.2, 0.0, abs(p.x)) * smoothstep(1.0, 0.0, abs(p.y)), smoothstep(0.2, 0.0, abs(p.y)) * smoothstep(1.0, 0.0, abs(p.x)));
    return max(cross, smoothstep(0.5, 0.0, length(p)));
  }
  if (id < 4.5) { vec2 a = abs(p) * 1.15; return smoothstep(1.0, 0.85, max(a.x, a.y)); }
  if (id < 5.5) {
    vec2 h = (p - vec2(-0.25, -0.55)) * vec2(1.0, 1.3);
    float head = smoothstep(0.42, 0.3, length(h));
    float stem = step(abs(p.x - 0.12), 0.09) * step(-0.55, p.y) * step(p.y, 0.8);
    float flag = step(0.12, p.x) * step(p.x, 0.55) * step(abs(p.y - 0.7 + (p.x - 0.12) * 0.7), 0.12);
    return max(max(head, stem), flag);
  }
  float top = step(abs(p.y - 0.65), 0.14) * step(abs(p.x), 0.6);
  float bot = step(abs(p.y + 0.65), 0.14) * step(abs(p.x), 0.6);
  float diag = step(abs(p.y - 1.083 * p.x) * 0.7, 0.14) * step(abs(p.y), 0.7);
  return max(max(top, bot), diag);
}
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  float a = vAlpha * mask(p, vShape);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;

const SHIELD_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const SHIELD_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
  gl_FragColor = vec4(uColor, f * uAlpha);
}`;

function radialTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function circlePoints(radius: number, n = 72): BufferGeometry {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(Math.cos(a) * radius, Math.sin(a) * radius, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
  return g;
}

export class VinniEffectRenderer {
  readonly system: EffectSystem;
  private root = new Group();
  private points: Points;
  private pointsMat: ShaderMaterial;
  private geo = new BufferGeometry();
  private aura: Mesh;
  private auraTex: CanvasTexture;
  private rings: Mesh[] = [];
  private ringGeo = new RingGeometry(0.94, 1, 64);
  private shield: Mesh | null = null;
  private holo: Line[] = [];
  private tmpColor = new Color();
  private scene: VinniScene;
  private disposed = false;
  private tmp = new Vector3();

  constructor(scene: VinniScene, settings: Partial<EffectSettings> = {}) {
    this.scene = scene;
    this.system = new EffectSystem({ tier: scene.tier, ...settings });
    const b = this.system.buffers;
    const attr = (arr: Float32Array, n: number) => new BufferAttribute(arr, n).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('position', attr(b.pos, 3));
    this.geo.setAttribute('aColor', attr(b.col, 3));
    this.geo.setAttribute('aSize', attr(b.size, 1));
    this.geo.setAttribute('aAlpha', attr(b.alpha, 1));
    this.geo.setAttribute('aShape', attr(b.shape, 1));
    this.pointsMat = new ShaderMaterial({ vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, transparent: true, depthWrite: false, uniforms: { uScale: { value: 300 } } });
    this.points = new Points(this.geo, this.pointsMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;

    this.auraTex = radialTexture();
    this.aura = new Mesh(new PlaneGeometry(5.2, 5.2), new MeshBasicMaterial({ map: this.auraTex, transparent: true, depthWrite: false, opacity: 0, toneMapped: false, color: 0x7dd3fc }));
    this.aura.position.set(0, 1.35, -0.9);
    this.aura.renderOrder = -5;

    const ringMat = () => new MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, depthWrite: false, opacity: 0, side: DoubleSide, toneMapped: false });
    for (let i = 0; i < TIER_BUDGET[scene.tier].rings; i++) {
      const m = new Mesh(this.ringGeo, ringMat());
      m.visible = false;
      m.renderOrder = 8;
      this.rings.push(m);
      this.root.add(m);
    }

    if (TIER_BUDGET[scene.tier].shield) {
      const seg = scene.tier === 'high' ? [40, 24] : [24, 14];
      this.shield = new Mesh(
        new SphereGeometry(1, seg[0], seg[1]),
        new ShaderMaterial({ vertexShader: SHIELD_VERT, fragmentShader: SHIELD_FRAG, transparent: true, depthWrite: false, uniforms: { uColor: { value: new Color(0x7dd3fc) }, uAlpha: { value: 0 } } }),
      );
      this.shield.scale.set(1.18, 1.45, 1.0);
      this.shield.position.set(0, 1.34, 0);
      this.shield.visible = false;
      this.shield.renderOrder = 9;
      this.root.add(this.shield);
    }

    for (const [r, tilt] of [[1.32, 0.0], [1.0, 1.1]] as const) {
      const line = new Line(circlePoints(r), new LineDashedMaterial({ color: 0x4cc9f0, dashSize: 0.14, gapSize: 0.1, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      line.computeLineDistances();
      line.position.set(0, 1.5, 0.1);
      line.rotation.x = Math.PI / 2 - tilt;
      line.visible = false;
      line.renderOrder = 7;
      this.holo.push(line);
      this.root.add(line);
    }

    this.root.add(this.points, this.aura);
    scene.fx.add(this.root);
    this.setViewport();
  }

  /** Call after the scene was resized: particle size depends on the canvas height. */
  setViewport(): void {
    const h = this.scene.renderer.domElement.height || 300;
    const tan = Math.tan((this.scene.camera.fov * Math.PI) / 360);
    this.pointsMat.uniforms.uScale.value = h / (2 * tan);
  }

  /** Hands the animation controller's effect commands to the system. */
  apply(commands: EffectCommand[]): void {
    for (const c of commands) {
      if (c.op === 'start') this.system.request(c.request);
      else this.system.stop(c.owner);
    }
  }

  configure(s: Partial<EffectSettings>): void {
    this.system.configure(s);
    if (!this.system.settings.enabled) this.syncVisuals();
  }

  /** Advances the effects and updates the three.js objects. */
  update(dt: number, aim?: { x: number; y: number }): void {
    if (this.disposed) return;
    const ctx: EffectContext = {
      aim,
      anchor: (name) => {
        const p = this.scene.bonePosition(name);
        return p ?? undefined;
      },
    };
    this.system.update(dt, ctx);
    this.syncVisuals();
  }

  private syncVisuals(): void {
    const s = this.system;
    const geo = this.geo;
    for (const n of ['position', 'aColor', 'aSize', 'aAlpha', 'aShape']) (geo.getAttribute(n) as BufferAttribute).needsUpdate = true;
    // aura
    const am = this.aura.material as MeshBasicMaterial;
    am.opacity = s.aura.alpha;
    this.tmpColor.setRGB(...hexToRgb(s.aura.color));
    am.color.copy(this.tmpColor);
    this.aura.visible = s.aura.alpha > 0.004;
    // rings
    for (let i = 0; i < this.rings.length; i++) {
      const m = this.rings[i];
      const r = s.rings[i];
      if (!r || r.alpha <= 0.004) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(r.x, r.y, r.z);
      m.rotation.set(r.plane === 'floor' ? -Math.PI / 2 : 0, 0, 0);
      m.scale.setScalar(Math.max(0.01, r.r));
      const mat = m.material as MeshBasicMaterial;
      mat.opacity = r.alpha;
      mat.color.setRGB(...hexToRgb(r.color));
    }
    // shield
    if (this.shield) {
      const u = (this.shield.material as ShaderMaterial).uniforms;
      u.uAlpha.value = s.shield;
      this.shield.visible = s.shield > 0.004;
    }
    // holographic rings (a slow turn)
    for (let i = 0; i < this.holo.length; i++) {
      const l = this.holo[i];
      const mat = l.material as LineDashedMaterial;
      mat.opacity = s.holo.alpha;
      l.visible = s.holo.alpha > 0.004;
      l.rotation.z = s.holo.angle * (i === 0 ? 1 : -0.7);
    }
  }

  /** Counters for the performance manager and the tests. */
  get info(): { particlesAlive: number; ringsVisible: number; objects: number } {
    return { particlesAlive: this.system.stats.alive, ringsVisible: this.rings.filter((r) => r.visible).length, objects: this.root.children.length };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.fx.remove(this.root);
    this.geo.dispose();
    this.pointsMat.dispose();
    this.aura.geometry.dispose();
    (this.aura.material as MeshBasicMaterial).dispose();
    this.auraTex.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) (r.material as MeshBasicMaterial).dispose();
    if (this.shield) {
      this.shield.geometry.dispose();
      (this.shield.material as ShaderMaterial).dispose();
    }
    for (const l of this.holo) {
      l.geometry.dispose();
      (l.material as LineDashedMaterial).dispose();
    }
    this.tmp.set(0, 0, 0);
    this.system.clear();
  }
}
