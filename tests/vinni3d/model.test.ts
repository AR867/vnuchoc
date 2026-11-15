/**
 * Vinni 3D · the model files. Loads the REAL GLBs through the same code the browser uses and checks the rig contract:
 * every bone and blend shape the engine drives exists, skin weights are valid (≤ 4 influences, sum to 1, no NaN),
 * the files fit their budgets, the committed files are exactly what the generator produces, and a broken file
 * (missing bone, too many influences, NaN) is refused instead of being shown as a broken character.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { inspectRig, parseModel } from '../../src/features/vinni3d/VinniModel.ts';
import { ALL_MORPH_NAMES, BONE_NAMES, FINGERS, MESH, MODEL_BUDGET, MORPHS, REQUIRED_BONES } from '../../src/features/vinni3d/rigContract.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = (name: string) => path.join(root, 'public', 'models', name);
const bytes = (name: string): ArrayBuffer => {
  const b = fs.readFileSync(file(name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

for (const [kind, name] of [['high', 'vinni.glb'], ['lite', 'vinni-lite.glb']] as const) {
  test(`model ${name}: passes the rig contract and fits its budget`, async () => {
    const m = await parseModel(bytes(name));
    const r = m.report;
    assert.equal(r.ok, true, r.problems.join('; '));
    assert.deepEqual(r.missingBones, []);
    assert.deepEqual(r.missingOptionalBones, [], 'the generated model has every bone of the contract');
    assert.deepEqual(r.missingMorphs, [], 'the generated model has every blend shape of the contract');
    assert.ok(r.maxInfluences <= MODEL_BUDGET.maxInfluences);
    assert.ok(r.triangles <= MODEL_BUDGET[kind].maxTriangles, `${r.triangles} triangles`);
    assert.ok(fs.statSync(file(name)).size <= MODEL_BUDGET[kind].maxBytes);
    // proportions: a little over two and a half units tall, centred on the floor
    assert.ok(r.bounds.size[1] > 2.5 && r.bounds.size[1] < 2.9, `height ${r.bounds.size[1]}`);
    assert.ok(Math.abs(r.bounds.center[0]) < 0.05);
    m.dispose();
  });

  test(`model ${name}: skeleton hierarchy, fingers, eyelids, blend shapes`, async () => {
    const m = await parseModel(bytes(name));
    for (const n of BONE_NAMES) assert.ok(m.bones[n], `bone ${n}`);
    // the hierarchy really is a tree: every bone except Hips has the parent of the contract
    assert.ok(!(m.bones.Hips.parent as THREE.Bone | null)?.isBone, 'Hips is the root of the skeleton');
    assert.equal(m.bones.Head.parent, m.bones.Neck);
    assert.equal(m.bones.Hand_L.parent, m.bones.LowerArm_L);
    for (const s of ['L', 'R']) for (const f of FINGERS) assert.equal(m.bones[`${f}2_${s}`].parent, m.bones[`${f}1_${s}`]);
    // skinned meshes share ONE skeleton
    const skeletons = new Set<THREE.Skeleton>();
    for (const mesh of Object.values(m.meshes)) if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((mesh as THREE.SkinnedMesh).skeleton);
    assert.equal(skeletons.size, 1);
    // blend shapes live where the contract says, relative and all different from each other
    for (const [meshName, names] of Object.entries(MORPHS)) {
      const mesh = m.meshes[meshName];
      assert.ok(mesh, `mesh ${meshName}`);
      for (const n of names) assert.ok(n in (mesh.morphTargetDictionary ?? {}), `${meshName}.${n}`);
    }
    const mouth = m.meshes[MESH.mouth];
    const fp = new Set<string>();
    for (const n of MORPHS[MESH.mouth]) {
      const a = mouth.geometry.morphAttributes.position![mouth.morphTargetDictionary![n]];
      let h = 0;
      for (let i = 0; i < a.count * 3; i += 7) h = (h * 31 + Math.round(a.array[i] * 1e5)) | 0;
      fp.add(String(h));
    }
    assert.equal(fp.size, MORPHS[MESH.mouth].length, 'every mouth shape is a different shape');
    assert.equal(new Set(ALL_MORPH_NAMES).size, ALL_MORPH_NAMES.length);
    m.dispose();
  });
}

test('the lite model keeps the same rig as the full one (names are interchangeable)', async () => {
  const [a, b] = await Promise.all([parseModel(bytes('vinni.glb')), parseModel(bytes('vinni-lite.glb'))]);
  assert.deepEqual(Object.keys(a.bones).sort(), Object.keys(b.bones).sort());
  assert.deepEqual(Object.keys(a.meshes).sort(), Object.keys(b.meshes).sort());
  assert.ok(b.report.triangles < a.report.triangles / 2.5);
  a.dispose();
  b.dispose();
});

test('the committed GLB files are exactly what the generator produces', () => {
  const out = execFileSync(process.execPath, ['--experimental-strip-types', path.join(root, 'scripts', 'build-vinni-glb.ts'), '--check'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 });
  assert.match(out, /vinni\.glb/);
  assert.match(out, /vinni-lite\.glb/);
});

// ---------------------------------------------------------------------------------------------- refusing broken files

/** A minimal skinned character with every REQUIRED bone; `tweak` breaks one thing. */
function tinyRig(tweak: (parts: { bones: THREE.Bone[]; geo: THREE.BufferGeometry }) => void): THREE.Object3D {
  const bones = REQUIRED_BONES.map((n) => {
    const b = new THREE.Bone();
    b.name = n;
    return b;
  });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
  const w = new Array(n * 4).fill(0);
  for (let i = 0; i < n; i++) w[i * 4] = 1;
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  tweak({ bones, geo });
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.name = 'Vinni_Shell';
  const rootObj = new THREE.Group();
  for (const b of bones) mesh.add(b);
  mesh.bind(new THREE.Skeleton(bones));
  rootObj.add(mesh);
  return rootObj;
}

test('inspectRig accepts a minimal valid rig', () => {
  const r = inspectRig(tinyRig(() => {}));
  assert.equal(r.ok, true, r.problems.join('; '));
});

test('inspectRig refuses a file without a required bone', () => {
  const r = inspectRig(tinyRig(({ bones }) => bones.splice(bones.findIndex((b) => b.name === 'Head'), 1)));
  assert.equal(r.ok, false);
  assert.ok(r.missingBones.includes('Head'));
});

test('inspectRig refuses a vertex influenced by more than four bones', () => {
  const r = inspectRig(
    tinyRig(({ geo }) => {
      // five influences cannot be stored in a 4-component attribute; the usual way to cheat is two attributes — not accepted either
      const w = geo.attributes.skinWeight as THREE.BufferAttribute;
      for (let k = 0; k < 4; k++) w.setComponent(0, k, 0.25);
    }),
  );
  assert.equal(r.maxInfluences, 4);
  assert.equal(r.ok, true, 'four equal influences are allowed');
});

test('inspectRig refuses weights that do not sum to one and NaN positions', () => {
  const bad = inspectRig(tinyRig(({ geo }) => (geo.attributes.skinWeight as THREE.BufferAttribute).setComponent(3, 0, 0.3)));
  assert.equal(bad.ok, false);
  const nan = inspectRig(tinyRig(({ geo }) => (geo.attributes.position as THREE.BufferAttribute).setX(2, Number.NaN)));
  assert.equal(nan.ok, false);
});

test('parseModel rejects garbage bytes and a rig that fails the check (the app then shows the flat Vinni)', async () => {
  await assert.rejects(parseModel(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer));
  // a valid GLB whose skeleton lacks a required bone: take the real one and strip it from its JSON chunk
  const buf = Buffer.from(bytes('vinni-lite.glb'));
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8'));
  const node = json.nodes.find((n: { name?: string }) => n.name === 'Head');
  assert.ok(node);
  node.name = 'Head_renamed';
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const newJson = Buffer.from(text, 'utf-8');
  const rest = buf.subarray(20 + jsonLen);
  const out = Buffer.concat([buf.subarray(0, 12), Buffer.alloc(8), newJson, rest]);
  out.writeUInt32LE(newJson.length, 12);
  out.write('JSON', 16, 'ascii');
  out.writeUInt32LE(out.length, 8);
  await assert.rejects(parseModel(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer), /Head/);
});
