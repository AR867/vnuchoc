/**
 * Turns one `VinniFrame` into bone rotations, bone offsets, blend-shape weights and material brightness.
 * The only place that knows both the frame channels and the rig. Works with any model that follows rigContract.ts:
 * a bone or a morph target that is missing is simply skipped.
 *
 * Axes (character faces +Z, its left is +X): arm lift = rotation about Z, arm forward = about −X, forearm bend = about −X,
 * finger curl = about Z (about Y for the thumb), head nod = about +X (looks down), yaw = about +Y.
 */
import { MeshStandardMaterial, Quaternion, Vector3, type Bone, type Material, type Mesh } from 'three';
import { FINGERS, MESH, MORPHS } from './rigContract.ts';
import type { RimControl, VinniModel } from './VinniModel.ts';
import type { VinniFrame } from './VinniAnimationTypes.ts';

const AX = new Vector3(1, 0, 0);
const AZ = new Vector3(0, 0, 1);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const qA = new Quaternion();
const qB = new Quaternion();

export interface LookHandles {
  glowMaterials: MeshStandardMaterial[];
  cheekMaterial: MeshStandardMaterial | null;
  rim: RimControl;
}

export class VinniRigDriver {
  private model: VinniModel;
  private look: LookHandles;
  private glowBase: number[];
  /** meshes that carry the mouth blend shapes (fill and outline), looked up once */
  private mouthMeshes: Mesh[];
  private cheekMesh: Mesh | null;
  private weightsScratch: Record<string, number> = {};

  constructor(model: VinniModel, look: LookHandles) {
    this.model = model;
    this.look = look;
    this.glowBase = look.glowMaterials.map((m) => m.emissiveIntensity);
    this.mouthMeshes = [model.meshes[MESH.mouth], model.meshes[MESH.mouthLine]].filter(Boolean) as Mesh[];
    this.cheekMesh = (model.meshes[MESH.cheeks] as Mesh | undefined) ?? null;
  }

  private bone(name: string): Bone | undefined {
    return this.model.bones[name];
  }
  private rot(name: string, x: number, y: number, z: number) {
    const b = this.bone(name);
    if (b) b.rotation.set(x, y, z, 'XYZ');
  }
  private offset(name: string, dx: number, dy: number, dz: number) {
    const b = this.bone(name);
    const r = this.model.restPos[name];
    if (b && r) b.position.set(r.x + dx, r.y + dy, r.z + dz);
  }
  private setMorph(mesh: Mesh | undefined | null, name: string, w: number) {
    if (!mesh?.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    const i = mesh.morphTargetDictionary[name];
    if (i !== undefined) mesh.morphTargetInfluences[i] = w;
  }

  apply(f: VinniFrame): void {
    const squash = f.squash;
    const keep = 1 / Math.sqrt(squash); // breathing keeps the volume: taller = a bit narrower

    // ---- body
    const pres = 0.78 + 0.22 * f.presence;
    this.model.root.scale.setScalar(pres);
    this.offset('Hips', f.hipSway, f.bob * 0.9 - f.crouch * 0.14, 0);
    this.rot('Hips', 0, f.bodyYaw, 0);
    this.rot('Spine', f.spineBend * 0.55, f.spineTwist * 0.5, f.bodyTilt * 0.6);
    this.rot('Chest', f.spineBend * 0.45, f.spineTwist * 0.5, f.bodyTilt * 0.4);
    const chest = this.bone('Chest');
    if (chest) chest.scale.set(keep, squash, keep);
    this.rot('Neck', f.headNod * 0.35, f.headYaw * 0.35, f.headTilt * 0.35);
    this.rot('Head', f.headNod * 0.65, f.headYaw * 0.65, f.headTilt * 0.65);
    this.rot('Antenna1', f.antenna * 0.12, 0, f.antenna * 0.35);
    this.rot('Antenna2', f.antenna * 0.16, 0, f.antenna * 0.55);

    // ---- eyes, lids, brows
    this.rot('Eye_L', -f.lookY * 0.3, f.lookX * 0.42, 0);
    this.rot('Eye_R', -f.lookY * 0.3, f.lookX * 0.42, 0);
    const openLoss = 1 - f.eyeOpen;
    for (const s of ['L', 'R'] as const) {
      const m = s === 'L' ? 1 : -1;
      const blink = s === 'L' ? f.blinkL : f.blinkR;
      const upper = clamp01(openLoss + blink + f.squint * 0.3 + f.sleepy * 0.5 + f.lidAngry * 0.25 + f.lidSad * 0.3 + f.happy * 0.25 - f.lidsWide * 0.3);
      const lower = clamp01(openLoss * 0.9 + blink * 0.95 + f.squint * 0.35 + f.happy * 0.75);
      const roll = m * (f.lidAngry - f.lidSad) * 0.35;
      this.rot(`LidUp_${s}`, upper * 1.66, 0, roll);
      this.rot(`LidLow_${s}`, -lower * 1.5, 0, 0);
      const brow = s === 'L' ? f.browL : f.browR;
      this.offset(`Brow_${s}`, 0, brow * 0.05 + f.lidsWide * 0.02 - f.lidAngry * 0.015, 0);
      this.rot(`Brow_${s}`, 0, 0, -m * f.browTilt * 0.5);
    }

    // ---- shoulders and arms
    for (const s of ['L', 'R'] as const) {
      const sg = s === 'L' ? 1 : -1;
      const lift = s === 'L' ? f.armLiftL + f.armSwingL : f.armLiftR + f.armSwingR;
      const fwd = s === 'L' ? f.armFwdL : f.armFwdR;
      const shrug = s === 'L' ? f.shoulderL : f.shoulderR;
      this.offset(`Shoulder_${s}`, 0, shrug * 0.05, 0);
      const arm = this.bone(`UpperArm_${s}`);
      if (arm) {
        qA.setFromAxisAngle(AZ, sg * lift);
        qB.setFromAxisAngle(AX, -fwd);
        arm.quaternion.copy(qA).multiply(qB);
      }
      this.rot(`LowerArm_${s}`, -(s === 'L' ? f.elbowL : f.elbowR), 0, 0);
      this.rot(`Hand_${s}`, 0, 0, sg * (s === 'L' ? f.wristL : f.wristR));
      const fist = s === 'L' ? f.fingerL : f.fingerR;
      const point = s === 'L' ? f.pointL : f.pointR;
      const curlSign = -sg; // fingers close towards the palm, which faces the body
      for (const fin of FINGERS) {
        let curl = fist;
        if (fin === 'Index') curl = fist * (1 - point);
        else if (fin !== 'Thumb') curl = fist + (1 - fist) * point;
        else curl = fist * 0.55 + point * 0.35;
        if (fin === 'Thumb') {
          this.rot(`${fin}1_${s}`, 0, curlSign * curl * 0.7, 0);
          this.rot(`${fin}2_${s}`, 0, curlSign * curl * 0.9, 0);
        } else {
          this.rot(`${fin}1_${s}`, 0, 0, curlSign * curl * 1.15);
          this.rot(`${fin}2_${s}`, 0, 0, curlSign * curl * 1.35);
        }
      }
      // ---- legs
      const leg = s === 'L' ? f.legL : f.legR;
      const knee = s === 'L' ? f.kneeL : f.kneeR;
      const thigh = -(leg + f.crouch * 0.9);
      const shin = knee + f.crouch * 1.5;
      this.rot(`UpperLeg_${s}`, thigh, 0, 0);
      this.rot(`LowerLeg_${s}`, shin, 0, 0);
      this.rot(`Foot_${s}`, -(thigh + shin), 0, 0); // the foot stays flat on the floor
    }

    // ---- blend shapes: mouth
    const w = this.weightsScratch;
    const c = f.mouthCurve;
    w.smile = clamp01((c - 0.6) / 0.4);
    w.press = clamp01(c >= 0 ? (0.6 - c) / 0.6 : 1 + c) * (c >= 0.6 ? 0 : 1) + f.mouthPress;
    w.frown = clamp01(-c);
    w.openA = clamp01(f.mouthOpen);
    w.openO = f.mouthRound;
    w.wideE = f.mouthWide;
    w.pucker = f.mouthPucker;
    w.smirkL = clamp01(f.mouthSkew);
    w.smirkR = clamp01(-f.mouthSkew);
    w.laugh = f.mouthLaugh;
    w.surprise = clamp01((f.mouthRound - 0.8) / 0.2) * 0.5;
    for (const mesh of this.mouthMeshes) for (const name of MORPHS[MESH.mouth]) this.setMorph(mesh, name, clamp01(w[name] ?? 0));
    // ---- cheeks
    this.setMorph(this.cheekMesh, 'puffL', clamp01(f.cheekL + w.smile * 0.25));
    this.setMorph(this.cheekMesh, 'puffR', clamp01(f.cheekR + w.smile * 0.25));
    if (this.look.cheekMaterial) {
      this.look.cheekMaterial.opacity = clamp01(f.blush);
      if (this.cheekMesh) this.cheekMesh.visible = f.blush > 0.02;
    }
    // ---- glow
    const k = (0.35 + 1.3 * Math.min(1.2, Math.max(0, f.glow))) * (0.55 + 0.45 * f.presence) + (1 - f.presence) * 0.9;
    this.look.glowMaterials.forEach((m, i) => {
      m.emissiveIntensity = this.glowBase[i] * k;
    });
    this.look.rim.strength.value = this.look.rim.base * (0.45 + 1.1 * Math.min(1.2, Math.max(0, f.glow)));
  }

  /** Back to the neutral pose (used before measuring and when the model is shown as a still). */
  reset(): void {
    for (const [name, b] of Object.entries(this.model.bones)) {
      b.rotation.set(0, 0, 0);
      b.scale.set(1, 1, 1);
      const r = this.model.restPos[name];
      if (r) b.position.copy(r);
    }
  }
}

export type { Material };
