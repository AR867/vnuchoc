/**
 * What is shown where real 3D is not wanted or not possible: while the model loads, with the lightweight setting on,
 * without WebGL, after a lost context or when the device is too slow. It is the existing flat Vinni, unchanged.
 */
import React from 'react';
import { VinniMascot } from '../../components/VinniMascot';

const flatSize = (h: number): 'sm' | 'md' | 'lg' | 'hero' => (h < 120 ? 'sm' : h < 200 ? 'md' : h < 300 ? 'lg' : 'hero');

export const VinniFallback: React.FC<{ height: number; children?: React.ReactNode }> = ({ height, children }) => (
  <>{children ?? <VinniMascot size={flatSize(height)} showMiniWorld={false} showStatusCard={false} />}</>
);

export default VinniFallback;
