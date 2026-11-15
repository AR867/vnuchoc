/**
 * Vinni 3D · the rig driver on the REAL model: the axis conventions that were tuned by eye (which way an arm lifts, the
 * body leans, the head nods, a lid closes, a finger curls, the mouth shapes) are pinned here as measurements of bone world
 * positions and morph weights, so a later change cannot silently turn Vinni inside out. Also: missing optional bones are
 * skipped, `reset()` restores the rest pose, presence scales the character, glow drives the materials.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshStandardMaterial, Vector3 } from 'three';
import { parseModel, type VinniModel } from '../../src/features/vinni3d/VinniModel.ts';
import { VinniRigDriver } from '../../src/features/vinni3d/VinniRigDriver.ts';
import { createFrame, type VinniFrame } from '../../src/features/vinni3d/VinniAnimationTypes.ts';
import { MESH, MORPHS } from '../../src/features/vinni3d/rigContract.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = async (file = 'vinni.glb'): Promise<VinniModel> => {
  const b = fs.readFileSync(path.join(root, 'public', 'models', file));
  return parseModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

async function rig(file?: string) {
  const model = await load(file);
  const glow = [new MeshStandardMaterial({ emissiveIntensity: 1 }), new MeshStandardMaterial({ emissiveIntensity: 1 })];
  const cheek = new MeshStandardMaterial({ transparent: true, opacity: 1 });
  const rim = { strength: { value: 0.5 }, base: 0.5 };
  const driver = new VinniRigDriver(model, { glowMaterials: glow, cheekMaterial: cheek, rim });
  /** applies a frame and takes a SNAPSHOT of every bone's world position (a later pose must not change an earlier snapshot) */
  const at = (p: Partial<VinniFrame>) => {
    const f = { ...createFrame(), ...p };
    driver.reset();
    driver.apply(f);
    model.root.updateMatrixWorld(true);
    const snap: Record<string, Vector3> = {};
    for (const [name, bone] of Object.entries(model.bones)) snap[name] = bone.getWorldPosition(new Vector3());
    return (name: string): Vector3 => snap[name];
  };
  // the model exactly as it was loaded, before the driver touched anything
  model.root.updateMatrixWorld(true);
  const bare: Record<string, Vector3> = {};
  for (const [name, bone] of Object.entries(model.bones)) bare[name] = bone.getWorldPosition(new Vector3());
  return { model, driver, at, glow, cheek, rim, bare };
}

test('rest pose: the character faces +Z, his left side is +X, hands hang below the shoulders', async () => {
  const { at, model } = await rig();
  const p = at({});
  assert.ok(p('Hand_L').x > 0.3 && p('Hand_R').x < -0.3, 'left hand on +X, right on −X');
  assert.ok(p('Hand_L').y < p('UpperArm_L').y && p('Hand_R').y < p('UpperArm_R').y, 'arms hang');
  assert.ok(p('Eye_L').z > p('Head').z, 'eyes are in front of the head centre');
  assert.ok(p('Head').y > p('Chest').y && p('Foot_L').y < p('Hips').y, 'head above chest, feet below hips');
  assert.ok(model.bones.Hips.parent === null || !(model.bones.Hips.parent as any).isBone);
});

test('arms: lift raises the hand on its own side; forward swings it towards +Z; the elbow folds the forearm up', async () => {
  const { at } = await rig();
  const rest = at({});
  const upL = at({ armLiftL: 2.5, elbowL: 0.2 });
  assert.ok(upL('Hand_L').y > rest('Hand_L').y + 0.6, 'left lift raises the left hand');
  assert.ok(Math.abs(upL('Hand_R').y - rest('Hand_R').y) < 0.01, 'and not the right one');
  const upR = at({ armLiftR: 2.5, elbowR: 0.2 });
  assert.ok(upR('Hand_R').y > rest('Hand_R').y + 0.6 && Math.abs(upR('Hand_L').y - rest('Hand_L').y) < 0.01);
  // a moderate lift swings the arm OUT to its own side (not across the body): the sideways position tells the direction
  assert.ok(at({ armLiftL: 1.2 })('Hand_L').x > rest('Hand_L').x + 0.2, 'left arm lifts outwards (+X)');
  assert.ok(at({ armLiftR: 1.2 })('Hand_R').x < rest('Hand_R').x - 0.2, 'right arm lifts outwards (−X)');
  const fwd = at({ armFwdR: 1.3, elbowR: 0.1 });
  assert.ok(fwd('Hand_R').z > rest('Hand_R').z + 0.3, 'forward = +Z');
  const bent = at({ armFwdL: 1.3, elbowL: 2.0 });
  const straight = at({ armFwdL: 1.3, elbowL: 0.1 });
  assert.ok(bent('Hand_L').distanceTo(bent('UpperArm_L')) < straight('Hand_L').distanceTo(straight('UpperArm_L')) - 0.2, 'a bent elbow folds the hand back towards the shoulder');
  assert.ok(bent('Hand_L').y > straight('Hand_L').y - 0.05, 'and with the arm held forward the forearm rises rather than falls');
  // symmetric: the mirrored command moves the mirrored hand by the same amount
  const a = at({ armLiftL: 1.4 })('Hand_L');
  const b = at({ armLiftR: 1.4 })('Hand_R');
  assert.ok(Math.abs(a.y - b.y) < 1e-3 && Math.abs(a.x + b.x) < 1e-3 && Math.abs(a.z - b.z) < 1e-3);
});

test('body: lean forward, turn, crouch and step go the right way', async () => {
  const { at } = await rig();
  const rest = at({});
  assert.ok(at({ spineBend: 0.5 })('Head').z > rest('Head').z + 0.1, 'leaning forward moves the head towards +Z');
  assert.ok(at({ spineBend: -0.4 })('Head').z < rest('Head').z - 0.05, 'leaning back moves it away');
  assert.ok(at({ crouch: 0.8 })('Head').y < rest('Head').y - 0.08, 'crouching lowers the head');
  assert.ok(Math.abs(at({ crouch: 0.8 })('Foot_L').y - rest('Foot_L').y) < 0.2, 'while the feet stay on the floor');
  assert.ok(at({ bodyYaw: 0.6 })('Eye_L').x > rest('Eye_L').x + 0.1, 'a positive turn takes the face towards +X');
  assert.ok(at({ legL: 0.7 })('Foot_L').z > rest('Foot_L').z + 0.1, 'a leg swung forward puts the foot towards +Z');
  assert.ok(Math.abs(at({ legL: 0.7 })('Foot_R').z - rest('Foot_R').z) < 0.01, 'and only that leg');
  assert.ok(at({ bob: 0.2 })('Head').y > rest('Head').y + 0.15, 'bob lifts the whole body');
});

test('head and eyes: nod looks down, yaw turns towards +X, gaze moves the eyes', async () => {
  const { at, model } = await rig();
  const rest = at({});
  assert.ok(at({ headNod: 0.5 })('Eye_L').y < rest('Eye_L').y - 0.05, 'a positive nod lowers the face');
  assert.ok(at({ headYaw: 0.6 })('Eye_L').x > rest('Eye_L').x + 0.05, 'a positive yaw turns the face towards +X');
  const f = { ...createFrame(), lookX: 0.8, lookY: 0.5 };
  const d = new VinniRigDriver(model, { glowMaterials: [], cheekMaterial: null, rim: { strength: { value: 0 }, base: 0 } });
  d.apply(f);
  assert.ok(model.bones.Eye_L.rotation.y > 0.2, 'looking right (+X) turns the eye about +Y');
  assert.ok(model.bones.Eye_L.rotation.x < -0.05, 'looking up tilts the eye about −X');
});

test('eyelids close from above and below, brows move, and a blink is a full close', async () => {
  const { at, model } = await rig();
  at({});
  assert.ok(Math.abs(model.bones.LidUp_L.rotation.x) < 1e-6 && Math.abs(model.bones.LidLow_L.rotation.x) < 1e-6, 'open: lids parked');
  at({ blinkL: 1 });
  assert.ok(model.bones.LidUp_L.rotation.x > 1.5 && model.bones.LidLow_L.rotation.x < -1.3, 'closed: upper lid down, lower lid up');
  assert.ok(Math.abs(model.bones.LidUp_R.rotation.x) < 1e-6, 'a wink closes one eye only');
  at({ eyeOpen: 0.4 });
  assert.ok(model.bones.LidUp_L.rotation.x > 0.6 && model.bones.LidUp_R.rotation.x > 0.6, 'half-open eyes close both lids partly');
  const restBrow = at({})('Brow_L');
  assert.ok(at({ browL: 1 })('Brow_L').y > restBrow.y + 0.03, 'a raised brow goes up');
  assert.ok(at({ browL: -1 })('Brow_L').y < restBrow.y - 0.03, 'a lowered brow goes down');
  assert.ok(at({ lidsWide: 1 })('Brow_L').y > restBrow.y, 'wide eyes lift the brows a little');
});

test('fingers curl into a fist; pointing leaves the index extended and curls the others', async () => {
  const { at } = await rig();
  const reach = (p: Partial<VinniFrame>, finger: string) => {
    const f = at(p);
    return f(`${finger}2_L`).distanceTo(f('Hand_L'));
  };
  assert.ok(reach({ fingerL: 1 }, 'Middle') < reach({ fingerL: 0 }, 'Middle') - 0.03, 'a fist pulls the fingertip towards the palm');
  assert.ok(reach({ fingerL: 1, pointL: 1 }, 'Index') > reach({ fingerL: 1, pointL: 0 }, 'Index') + 0.03, 'pointing keeps the index finger out of the fist');
  assert.ok(reach({ fingerL: 1, pointL: 1 }, 'Middle') < reach({ fingerL: 0 }, 'Middle') - 0.03, 'while the middle finger stays curled');
});

test('mouth and cheeks: every command drives its own blend shape, on the fill and on the outline', async () => {
  const { at, model } = await rig();
  const w = (mesh: string, morph: string) => {
    const m = model.meshes[mesh];
    return m.morphTargetInfluences![m.morphTargetDictionary![morph]];
  };
  for (const mesh of [MESH.mouth, MESH.mouthLine]) {
    at({ mouthCurve: 1 });
    assert.ok(w(mesh, 'smile') > 0.9 && w(mesh, 'frown') < 0.01, `${mesh}: smile`);
    at({ mouthCurve: -1 });
    assert.ok(w(mesh, 'frown') > 0.9 && w(mesh, 'smile') < 0.01, `${mesh}: frown`);
    at({ mouthOpen: 0.8 });
    assert.ok(Math.abs(w(mesh, 'openA') - 0.8) < 1e-6, `${mesh}: open «A»`);
    at({ mouthRound: 1 });
    assert.ok(w(mesh, 'openO') > 0.99, `${mesh}: round «O»`);
    at({ mouthLaugh: 1 });
    assert.ok(w(mesh, 'laugh') > 0.99, `${mesh}: laugh`);
    at({ mouthSkew: 0.6 });
    assert.ok(w(mesh, 'smirkL') > 0.5 && w(mesh, 'smirkR') < 0.01, `${mesh}: smirk to one side`);
    at({ mouthSkew: -0.6 });
    assert.ok(w(mesh, 'smirkR') > 0.5 && w(mesh, 'smirkL') < 0.01);
    at({ mouthWide: 0.7, mouthPucker: 0.4, mouthPress: 0.5 });
    assert.ok(Math.abs(w(mesh, 'wideE') - 0.7) < 1e-6 && Math.abs(w(mesh, 'pucker') - 0.4) < 1e-6 && w(mesh, 'press') >= 0.5);
  }
  for (const name of MORPHS[MESH.mouth]) assert.equal(typeof w(MESH.mouth, name), 'number');
  at({ cheekL: 1, cheekR: 0, mouthCurve: 0 }); // no smile, which would puff both cheeks a little
  assert.ok(w(MESH.cheeks, 'puffL') > 0.99 && w(MESH.cheeks, 'puffR') < 0.01);
  // every weight stays within 0..1
  at({ mouthCurve: 1, mouthOpen: 1, mouthRound: 1, mouthWide: 1, mouthPucker: 1, mouthLaugh: 1, mouthPress: 1, mouthSkew: 1, cheekL: 1, cheekR: 1 });
  for (const mesh of [MESH.mouth, MESH.mouthLine, MESH.cheeks]) for (const x of model.meshes[mesh].morphTargetInfluences!) assert.ok(x >= 0 && x <= 1);
});

test('presence scales the character out of the glow; glow drives the materials and the rim; blush shows the cheeks', async () => {
  const { at, model, glow, rim, cheek } = await rig();
  at({ presence: 0 });
  assert.ok(Math.abs(model.root.scale.x - 0.78) < 1e-6);
  at({ presence: 1 });
  assert.equal(model.root.scale.x, 1);
  at({ glow: 0 });
  const dim = glow[0].emissiveIntensity;
  const dimRim = rim.strength.value;
  at({ glow: 1 });
  assert.ok(glow[0].emissiveIntensity > dim * 2 && rim.strength.value > dimRim * 2, 'brighter glow, brighter rim');
  at({ blush: 0 });
  assert.equal(model.meshes[MESH.cheeks].visible, false);
  at({ blush: 0.8 });
  assert.equal(model.meshes[MESH.cheeks].visible, true);
  assert.ok(Math.abs(cheek.opacity - 0.8) < 1e-6);
});

test('reset restores the model exactly as it was loaded; the lite model obeys the same conventions', async () => {
  const { at, driver, model, bare } = await rig();
  at({ armLiftL: 2.5, spineBend: 0.5, crouch: 0.8, headYaw: 0.5, bodyYaw: 0.7, fingerL: 1, blinkL: 1 });
  driver.reset();
  model.root.updateMatrixWorld(true);
  for (const [name, bone] of Object.entries(model.bones)) assert.ok(bone.getWorldPosition(new Vector3()).distanceTo(bare[name]) < 1e-5, `bone ${name} is back in place`);
  const lite = await rig('vinni-lite.glb');
  const lr = lite.at({});
  assert.ok(lite.at({ armLiftL: 2.5 })('Hand_L').y > lr('Hand_L').y + 0.6);
  assert.ok(lite.at({ spineBend: 0.5 })('Head').z > lr('Head').z + 0.1);
  assert.ok(lite.at({ crouch: 0.8 })('Head').y < lr('Head').y - 0.08);
});

test('a model without optional parts (fingers, brows, antenna, shoulders) is driven without errors', async () => {
  const model = await load('vinni-lite.glb');
  for (const n of Object.keys(model.bones)) if (/^(Thumb|Index|Middle|Ring)|^Brow_|^Antenna|^Shoulder_/.test(n)) delete model.bones[n];
  const driver = new VinniRigDriver(model, { glowMaterials: [], cheekMaterial: null, rim: { strength: { value: 0 }, base: 0 } });
  const f = { ...createFrame(), fingerL: 1, pointR: 1, browL: 1, antenna: 1, shoulderL: 0.5, armLiftL: 1.5, mouthCurve: 1 };
  assert.doesNotThrow(() => driver.apply(f));
  assert.doesNotThrow(() => driver.reset());
});
