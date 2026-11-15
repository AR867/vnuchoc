/**
 * <Vinnie3D /> — kept for the screens that already use it (home hero, assistant). It is now the 3D Vinni of
 * src/features/vinni3d (a skinned GLB model with the animation engine, the 100 emotions and soft effects) with exactly
 * the same props and the same `data-vinnie-*` attributes as the first 3D version, so nothing around it changes.
 * The first version's scene made of primitive shapes (VinnieScene.ts) is gone.
 */
export { Vinni3D as Vinnie3D, default } from '../features/vinni3d/Vinni3D';
export type { Vinni3DProps as Vinnie3DProps } from '../features/vinni3d/Vinni3D';
