import { Component, Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { Html, useGLTF } from '@react-three/drei';
import { MeshStandardMaterial } from 'three';
import type { FurnitureSpec, MaterialRole } from '../types';
import { prepareFurnitureModel } from '../lib/model';
import { furnitureParts } from './primitives';

interface Props {
  spec: FurnitureSpec;
  palette: Record<MaterialRole, string>;
  colors?: Partial<Record<MaterialRole, string>>;
}

class ModelBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <>
        {this.props.fallback}
        <Html center position={[0, 1, 0]} style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
          <span className="rounded-md bg-black/80 px-2 py-1 text-micro text-white">模型加载失败 · 显示简化家具</span>
        </Html>
      </>
    ) : this.props.children;
  }
}

function LoadedModel({ spec, colors }: Props) {
  const { scene } = useGLTF(spec.model!, false, false);
  const prepared = useMemo(() => prepareFurnitureModel(scene, spec), [scene, spec]);
  useEffect(() => {
    for (const { material, role, color } of prepared.materials) {
      if (material instanceof MeshStandardMaterial && color) {
        material.color.copy(color);
        if (role && colors?.[role]) material.color.set(colors[role]);
      }
    }
  }, [prepared, colors]);
  useEffect(() => () => {
    for (const { material } of prepared.materials) material.dispose();
  }, [prepared]);
  return <primitive object={prepared.object} dispose={null} />;
}

export function FurnitureModel({ spec, palette, colors }: Props) {
  const fallback = furnitureParts(spec.primitive, spec.size, palette);
  if (!spec.model) return fallback;
  return (
    <ModelBoundary key={spec.model} fallback={fallback}>
      <Suspense fallback={fallback}>
        <LoadedModel spec={spec} palette={palette} colors={colors} />
      </Suspense>
    </ModelBoundary>
  );
}
