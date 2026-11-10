/**
 * Vinnie 3D scene (three.js). Loaded lazily, only on devices that can run WebGL — see `Vinnie3D.tsx`.
 *
 * The model is PROCEDURAL: built from primitives (no external file, no CDN, no third-party asset licence).
 * It is driven only through `VinniePose`, so a future GLB model can replace `buildVinnie()` and reuse
 * everything else (state machine, smoothing, render loop, fallback). See STAGE_2_3D_VINNIE_IMPLEMENTATION.md.
 */
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPose, dampPose, snapPose, targetPose } from './pose.ts';
import type { RenderPlan, VinnieState } from './types.ts';

export interface SceneCallbacks {
  onContextLost: () => void;
  onContextRestored: () => void;
}

export interface VinnieSceneHandle {
  /** The effective state (from the state machine) and the time it began, ms on the `performance.now()` clock. */
  setTarget(state: VinnieState, startedAtMs: number): void;
  setAnimated(animated: boolean): void;
  /** Where the character should look, -1..1 (e.g. towards the pointer). */
  setLook(x: number, y: number): void;
  /** Off-screen or hidden tab → no frames at all. */
  setVisible(visible: boolean): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

const BLUE = 0x2f86f6;
const BLUE_DEEP = 0x1d5fd1;
const WHITE = 0xf5f9ff;
const NAVY = 0x0b1f4d;
const GLOW = 0x7dd3fc;

interface Rig {
  /** scene node holding the character and its shadow */
  root: Group;
  /** the character itself (moves with `bob`); the shadow stays on the floor */
  character: Group;
  body: Mesh;
  head: Group;
  eyeL: Group;
  eyeR: Group;
  arcL: Mesh;
  arcR: Mesh;
  smile: Object3D;
  mouthOpen: Mesh;
  cheeks: Mesh[];
  antenna: Group;
  antennaBall: Mesh;
  chestLight: Mesh;
  armL: Group;
  armR: Group;
  shadow: Mesh;
}

function std(color: number, roughness: number, metalness = 0): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness });
}

/** Soft round contact shadow, drawn into a tiny canvas (no image file). */
function makeShadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10,30,70,0.34)');
  grad.addColorStop(1, 'rgba(10,30,70,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function buildVinnie(): Rig {
  const blue = std(BLUE, 0.36);
  const blueDeep = std(BLUE_DEEP, 0.4);
  const white = std(WHITE, 0.28);
  const navy = std(NAVY, 0.18);
  const glowMat = new MeshStandardMaterial({ color: GLOW, emissive: new Color(GLOW), emissiveIntensity: 0.8, roughness: 0.3 });

  const root = new Group();

  // Body (egg) + white belly plate + soft chest light
  const body = new Mesh(new SphereGeometry(0.62, 40, 28), blue);
  body.position.y = 0.8;
  body.scale.set(1, 0.95, 0.88);
  root.add(body);

  const belly = new Mesh(new SphereGeometry(0.5, 32, 24), white);
  belly.position.set(0, 0.76, 0.43);
  belly.scale.set(0.82, 0.95, 0.3);
  root.add(belly);

  const chestLight = new Mesh(new CircleGeometry(0.085, 28), new MeshBasicMaterial({ color: GLOW }));
  chestLight.position.set(0, 0.88, 0.585);
  root.add(chestLight);

  // Feet
  for (const sx of [-1, 1]) {
    const foot = new Mesh(new SphereGeometry(0.2, 24, 16), white);
    foot.position.set(sx * 0.3, 0.1, 0.1);
    foot.scale.set(0.95, 0.55, 1.3);
    root.add(foot);
  }

  // Arms: pivot at the shoulder, hanging down along -Y
  const makeArm = (side: -1 | 1) => {
    const pivot = new Group();
    pivot.position.set(side * 0.66, 1.1, 0);
    const arm = new Mesh(new CapsuleGeometry(0.115, 0.36, 8, 18), blue);
    arm.position.y = -0.27;
    const hand = new Mesh(new SphereGeometry(0.15, 24, 18), white);
    hand.position.y = -0.58;
    pivot.add(arm, hand);
    root.add(pivot);
    return pivot;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Head: rounded box + white glossy face plate
  const head = new Group();
  head.position.y = 1.97;
  const skull = new Mesh(new RoundedBoxGeometry(1.55, 1.18, 1.22, 6, 0.44), blue);
  head.add(skull);
  const plate = new Mesh(new SphereGeometry(0.5, 40, 28), white);
  plate.position.z = 0.58;
  plate.scale.set(1.18, 0.82, 0.26);
  head.add(plate);

  // Eyes (big, dark, with highlights) and their «happy» arcs
  const makeEye = (side: -1 | 1) => {
    const g = new Group();
    g.position.set(side * 0.29, 0.07, 0.68);
    const ball = new Mesh(new SphereGeometry(0.168, 28, 20), navy);
    ball.scale.set(0.85, 1.3, 0.5);
    const hi = new Mesh(new SphereGeometry(0.056, 14, 12), new MeshBasicMaterial({ color: 0xffffff }));
    hi.position.set(0.05, 0.1, 0.08);
    const hi2 = new Mesh(new SphereGeometry(0.024, 12, 10), new MeshBasicMaterial({ color: 0xffffff }));
    hi2.position.set(-0.045, -0.08, 0.075);
    g.add(ball, hi, hi2);
    head.add(g);
    return g;
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  const makeArc = (side: -1 | 1) => {
    const arc = new Mesh(new TorusGeometry(0.105, 0.03, 10, 28, Math.PI), navy);
    arc.position.set(side * 0.28, 0.06, 0.7);
    arc.visible = false;
    head.add(arc);
    return arc;
  };
  const arcL = makeArc(-1);
  const arcR = makeArc(1);

  // Mouth: smile (flips to a frown with negative scale) and an open mouth
  const smile = new Mesh(new TorusGeometry(0.17, 0.028, 10, 32, Math.PI), navy);
  smile.rotation.z = Math.PI;
  const smileHolder = new Group();
  smileHolder.position.set(0, -0.12, 0.69);
  smileHolder.add(smile);
  head.add(smileHolder);

  const mouthOpen = new Mesh(new SphereGeometry(0.13, 22, 16), navy);
  mouthOpen.position.set(0, -0.2, 0.675);
  mouthOpen.scale.set(0.95, 0.1, 0.3);
  mouthOpen.visible = false;
  head.add(mouthOpen);

  // Cheeks
  const cheeks: Mesh[] = [];
  for (const sx of [-1, 1]) {
    const c = new Mesh(
      new CircleGeometry(0.075, 24),
      new MeshBasicMaterial({ color: 0xff9db8, transparent: true, opacity: 0.2, depthWrite: false })
    );
    c.position.set(sx * 0.43, -0.12, 0.665);
    c.scale.set(1.3, 0.8, 1);
    head.add(c);
    cheeks.push(c);
  }

  // Ear pods
  for (const sx of [-1, 1]) {
    const pod = new Mesh(new CylinderGeometry(0.2, 0.2, 0.18, 28), white);
    pod.rotation.z = Math.PI / 2;
    pod.position.x = sx * 0.82;
    const ring = new Mesh(new TorusGeometry(0.17, 0.035, 10, 28), blueDeep);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = sx * 0.9;
    head.add(pod, ring);
  }

  // Antenna
  const antenna = new Group();
  antenna.position.set(0, 0.58, 0);
  const stem = new Mesh(new CylinderGeometry(0.025, 0.032, 0.32, 12), blueDeep);
  stem.position.y = 0.16;
  const antennaBall = new Mesh(new SphereGeometry(0.095, 20, 16), glowMat);
  antennaBall.position.y = 0.37;
  antenna.add(stem, antennaBall);
  head.add(antenna);

  root.add(head);

  const shadow = new Mesh(
    new PlaneGeometry(2, 2),
    new MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.004, 0.05);

  const wrapper = new Group();
  wrapper.add(root, shadow);

  return { root: wrapper, character: root, body, head, eyeL, eyeR, arcL, arcR, smile: smileHolder, mouthOpen, cheeks, antenna, antennaBall, chestLight, armL, armR, shadow };
}

export function createVinnieScene(canvas: HTMLCanvasElement, plan: RenderPlan, cb: SceneCallbacks): VinnieSceneHandle {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: plan.quality === 'high',
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, plan.dprMax));

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.1, 60);

  let envTexture: Texture | null = null;
  if (plan.quality === 'high') {
    const pmrem = new PMREMGenerator(renderer);
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = envTexture;
    scene.environmentIntensity = 0.5;
  }

  scene.add(new HemisphereLight(0xffffff, 0xbcd9ff, 0.85));
  const key = new DirectionalLight(0xffffff, 2.1);
  key.position.set(3, 5, 6);
  const rim = new DirectionalLight(0x7cc4ff, 1.3);
  rim.position.set(-4, 3, -4);
  const fill = new DirectionalLight(0xfff1e0, 0.5);
  fill.position.set(-3, 1, 5);
  scene.add(key, rim, fill);

  const rig = buildVinnie();
  scene.add(rig.root);

  // ---- state
  let disposed = false;
  let animated = plan.animated;
  let visible = true;
  let raf = 0;
  let lastFrame = 0;
  let width = 1;
  let height = 1;
  let state: VinnieState = 'idle';
  let stateStart = performance.now();
  let lookX = 0;
  let lookY = 0;
  const pose = createPose();
  const minFrameMs = 1000 / Math.max(1, plan.fps);
  const glowBase = new Color(GLOW);
  const glowDim = new Color(0x9db4cc);
  const tmpColor = new Color();

  function applyPose(): void {
    const p = pose;
    rig.character.position.y = p.bob;
    rig.body.scale.set(1, 0.95 * p.squash, 0.88);
    rig.body.rotation.z = p.bodyTilt;

    rig.head.rotation.set(p.headNod - lookY * 0.1, p.headYaw + lookX * 0.22, p.headTilt, 'YXZ');

    const open = Math.max(0.06, p.eyeOpen);
    const isHappy = p.happy > 0.5;
    for (const [eye, side] of [
      [rig.eyeL, -1],
      [rig.eyeR, 1],
    ] as const) {
      eye.visible = !isHappy;
      eye.scale.y = open;
      eye.position.x = side * 0.29 + p.lookX * 0.05 + lookX * 0.03;
      eye.position.y = 0.07 + p.lookY * 0.04 + lookY * 0.02;
    }
    rig.arcL.visible = rig.arcR.visible = isHappy;

    const mouthIsOpen = p.mouthOpen > 0.07;
    rig.mouthOpen.visible = mouthIsOpen;
    rig.smile.visible = !mouthIsOpen;
    rig.mouthOpen.scale.y = 0.1 + p.mouthOpen * 0.95;
    rig.mouthOpen.position.y = -0.2 + (p.mouthCurve - 0.5) * 0.03;
    const curve = Math.abs(p.mouthCurve) < 0.05 ? 0.05 * Math.sign(p.mouthCurve || 1) : p.mouthCurve;
    rig.smile.scale.y = curve;
    rig.smile.position.y = -0.12 + (curve < 0 ? -0.1 : 0);

    for (const c of rig.cheeks) (c.material as MeshBasicMaterial).opacity = 0.1 + p.blush * 0.5;

    rig.antenna.rotation.z = p.antenna;
    const glow = Math.min(1, Math.max(0, p.glow));
    (rig.antennaBall.material as MeshStandardMaterial).emissiveIntensity = 0.15 + glow * 1.3;
    tmpColor.copy(glowDim).lerp(glowBase, glow);
    (rig.chestLight.material as MeshBasicMaterial).color.copy(tmpColor);

    const rest = 0.22;
    rig.armL.rotation.z = -(rest + p.armLiftL + p.armSwingL);
    rig.armR.rotation.z = rest + p.armLiftR + p.armSwingR;
    rig.armL.rotation.x = -p.armFwdL;
    rig.armR.rotation.x = -p.armFwdR;

    const s = 1 - Math.min(0.5, Math.max(0, p.bob)) * 0.8;
    rig.shadow.scale.set(s, s, s);
    (rig.shadow.material as MeshBasicMaterial).opacity = 0.55 + 0.45 * s;
  }

  function renderOnce(now: number): void {
    if (disposed) return;
    const t = now / 1000;
    const elapsed = Math.max(0, (now - stateStart) / 1000);
    const target = targetPose(state, t, elapsed, !animated);
    if (animated) {
      const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / 60;
      dampPose(pose, target, dt);
    } else {
      snapPose(pose, target);
    }
    applyPose();
    renderer.render(scene, camera);
  }

  function frame(now: number): void {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (now - lastFrame < minFrameMs - 1) return;
    renderOnce(now);
    lastFrame = now;
  }

  function startLoop(): void {
    if (raf || disposed || !visible || !animated) return;
    lastFrame = 0;
    raf = requestAnimationFrame(frame);
  }
  function stopLoop(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  let stillQueued = 0;
  /** Reduced-motion / hidden → draw a single still frame whenever something changes. */
  function requestStill(): void {
    if (animated || disposed || stillQueued) return;
    stillQueued = requestAnimationFrame((now) => {
      stillQueued = 0;
      renderOnce(now);
    });
  }

  function fitCamera(): void {
    const aspect = width / Math.max(1, height);
    camera.aspect = aspect;
    const dist = Math.max(6.9, 6.1 / aspect);
    camera.position.set(0, 1.5, dist);
    camera.lookAt(0, 1.38, 0);
    camera.updateProjectionMatrix();
  }

  const onLost = (e: Event) => {
    e.preventDefault();
    stopLoop();
    if (!disposed) cb.onContextLost();
  };
  const onRestored = () => {
    if (!disposed) cb.onContextRestored();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else if (visible) {
      startLoop();
      requestStill();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  fitCamera();

  return {
    setTarget(next, startedAtMs) {
      state = next;
      stateStart = startedAtMs;
      requestStill();
    },
    setAnimated(next) {
      if (animated === next) return;
      animated = next;
      if (animated) startLoop();
      else {
        stopLoop();
        requestStill();
      }
    },
    setLook(x, y) {
      lookX = Math.max(-1, Math.min(1, x));
      lookY = Math.max(-1, Math.min(1, y));
      requestStill();
    },
    setVisible(next) {
      visible = next;
      if (visible && !document.hidden) {
        startLoop();
        requestStill();
      } else {
        stopLoop();
      }
    },
    resize(w, h) {
      width = Math.max(1, Math.floor(w));
      height = Math.max(1, Math.floor(h));
      renderer.setSize(width, height, false);
      fitCamera();
      requestStill();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      if (stillQueued) cancelAnimationFrame(stillQueued);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      document.removeEventListener('visibilitychange', onVisibility);
      scene.traverse((obj: Object3D) => {
        const mesh = obj as Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as Material | Material[] | undefined;
        for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
          (m as MeshBasicMaterial).map?.dispose();
          m.dispose();
        }
      });
      envTexture?.dispose();
      renderer.dispose();
      // Hand the GPU context back at once: browsers allow only a few live contexts per page.
      renderer.forceContextLoss();
    },
  };
}
