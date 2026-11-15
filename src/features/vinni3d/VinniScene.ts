/**
 * The three.js side of Vinni 3D: renderer, lights, camera framing, soft floor shadow, the model and its rig driver.
 * No React in here and no animation decisions: it only draws the `VinniFrame` it is given.
 *
 * Everything that is allocated is released in `dispose()` (geometries, materials, textures, the environment map, the
 * renderer and its GL context); the performance tests count it.
 */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  Vector3,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { applyLook, loadModel, type QualityTier, type VinniModel } from './VinniModel.ts';
import { VinniRigDriver } from './VinniRigDriver.ts';
import { MODEL_FILES } from './rigContract.ts';
import type { VinniFrame } from './VinniAnimationTypes.ts';

export type Framing = 'full' | 'bust';

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  tier: QualityTier;
  framing?: Framing;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface SceneStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
}

const DPR_CAP: Record<QualityTier, number> = { high: 2, medium: 1.5, low: 1 };

export class VinniScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(28, 1, 0.1, 40);
  /** the character; rotated for the drag gesture */
  readonly stage = new Group();
  /** parent of every visual effect (the effect controller adds and removes things here) */
  readonly fx = new Group();
  readonly model: VinniModel;
  readonly driver: VinniRigDriver;
  readonly tier: QualityTier;
  private framing: Framing;
  private width = 1;
  private height = 1;
  private envTexture: Texture | null = null;
  private shadow: Mesh;
  private shadowTexture: CanvasTexture;
  private disposed = false;
  private lights: Array<{ dispose?: () => void }> = [];
  private offContext: () => void;
  private tmpV = new Vector3();

  private constructor(opts: SceneOptions, model: VinniModel) {
    this.tier = opts.tier;
    this.framing = opts.framing ?? 'full';
    this.model = model;
    const high = opts.tier === 'high';
    this.renderer = new WebGLRenderer({
      canvas: opts.canvas,
      alpha: true,
      antialias: opts.tier !== 'low',
      powerPreference: opts.tier === 'high' ? 'high-performance' : 'default',
      preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(new Color(0x000000), 0);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = high ? 1.05 : 1.15;

    // ---- light: a soft key from the upper left, a cool rim from behind, and (high) an environment for glossy reflections
    const key = new DirectionalLight(0xffffff, high ? 2.1 : 2.4);
    key.position.set(-2.2, 4.2, 4.5);
    const rim = new DirectionalLight(0x9be3ff, high ? 1.6 : 1.2);
    rim.position.set(3, 2.4, -3.5);
    const fill = new HemisphereLight(0xe8f4ff, 0x9db8e8, high ? 0.55 : 0.95);
    const amb = new AmbientLight(0xffffff, high ? 0.12 : 0.25);
    this.scene.add(key, rim, fill, amb);
    this.lights = [key, rim, fill, amb];
    if (high) {
      const pm = new PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.envTexture = pm.fromScene(room, 0.04).texture;
      this.scene.environment = this.envTexture;
      this.scene.environmentIntensity = 0.55;
      pm.dispose();
      room.dispose();
    }

    // ---- model
    const handles = applyLook(model, opts.tier);
    this.driver = new VinniRigDriver(model, handles);
    this.stage.add(model.root);
    this.scene.add(this.stage, this.fx);

    // ---- soft contact shadow (a radial gradient on a plane; far cheaper than a shadow map)
    this.shadowTexture = makeShadowTexture();
    this.shadow = new Mesh(
      new PlaneGeometry(2.6, 1.7),
      new MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false, opacity: 0.55 }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(0, 0.012, 0.05);
    this.scene.add(this.shadow);

    // ---- WebGL context loss: stop, tell the owner, who rebuilds or falls back
    const canvas = opts.canvas;
    const lost = (e: Event) => {
      e.preventDefault();
      opts.onContextLost?.();
    };
    const restored = () => opts.onContextRestored?.();
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    this.offContext = () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
    this.resize(canvas.clientWidth || 300, canvas.clientHeight || 300);
  }

  /** Downloads the model for the tier and builds the scene. Rejects when the file is missing or refused by the rig check. */
  static async create(opts: SceneOptions): Promise<VinniScene> {
    const url = opts.tier === 'high' ? MODEL_FILES.high : MODEL_FILES.lite;
    const model = await loadModel(url, opts.signal, opts.onProgress);
    if (opts.signal?.aborted) {
      model.dispose();
      throw new DOMException('aborted', 'AbortError');
    }
    try {
      return new VinniScene(opts, model);
    } catch (e) {
      model.dispose();
      throw e;
    }
  }

  setFraming(framing: Framing): void {
    this.framing = framing;
    this.fitCamera();
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1): void {
    this.width = Math.max(1, Math.round(cssWidth));
    this.height = Math.max(1, Math.round(cssHeight));
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, DPR_CAP[this.tier] ?? 1));
    this.renderer.setSize(this.width, this.height, false);
    this.fitCamera();
  }

  private fitCamera(): void {
    const aspect = this.width / this.height;
    this.camera.aspect = aspect;
    // what must be visible: the whole body with room for a raised arm, or head and chest
    const full = this.framing === 'full';
    const needH = full ? 3.0 : 1.75;
    const needW = full ? 2.5 : 1.95;
    const centerY = full ? 1.34 : 1.95;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const dist = Math.max(needH / 2 / tan, needW / 2 / (tan * aspect));
    this.camera.position.set(0, centerY + (full ? 0.18 : 0.1), dist);
    this.camera.lookAt(0, centerY, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Draws one frame. `yaw` is the user's drag rotation of the whole character. */
  render(frame: VinniFrame, yaw = 0): void {
    if (this.disposed) return;
    this.driver.apply(frame);
    this.stage.rotation.y = yaw;
    this.stage.position.y = 0;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * World position of a named part of the model (a bone), for effects that must start at a hand or around the head.
   * «Head» and «Chest» are shifted from the bone pivot to the middle of the head / the chest light; «Feet» is the floor.
   */
  bonePosition(name: string): { x: number; y: number; z: number } | null {
    if (name === 'Feet') return { x: 0, y: 0.03, z: 0.05 };
    const b = this.model.bones[name];
    if (!b) return null;
    b.getWorldPosition(this.tmpV);
    const shift = name === 'Head' ? [0, 0.46, 0.1] : name === 'Chest' ? [0, -0.05, 0.4] : [0, 0, 0];
    return { x: this.tmpV.x + shift[0], y: this.tmpV.y + shift[1], z: this.tmpV.z + shift[2] };
  }

  /** Renderer counters (draw calls, triangles, GPU objects) for the performance manager and the tests. */
  stats(): SceneStats {
    const i = this.renderer.info;
    return { drawCalls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offContext();
    this.fx.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((x) => x.dispose());
      }
    });
    this.model.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as MeshBasicMaterial).dispose();
    this.shadowTexture.dispose();
    this.envTexture?.dispose();
    this.lights.forEach((l) => l.dispose?.());
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

function makeShadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(20,45,110,0.62)');
    grad.addColorStop(0.55, 'rgba(20,45,110,0.22)');
    grad.addColorStop(1, 'rgba(20,45,110,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
