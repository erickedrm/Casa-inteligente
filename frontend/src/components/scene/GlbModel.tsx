import React, { Component, ReactNode, Suspense, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

interface ErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

class GlbErrorBoundary extends Component<
  ErrorBoundaryProps,
  { hasError: boolean }
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function LoadedGlb({ url }: { url: string }) {
  const gltf = useGLTF(url);
  const cloned = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return copy;
  }, [gltf.scene]);

  return <primitive object={cloned} />;
}

export const GlbModel: React.FC<{ url: string }> = ({ url }) => {
  const fallbackBox = (
    <mesh position={[0, 0.4, 0]} castShadow>
      <boxGeometry args={[0.7, 0.8, 0.7]} />
      <meshStandardMaterial color="#f59e0b" wireframe />
    </mesh>
  );

  return (
    <GlbErrorBoundary fallback={fallbackBox}>
      <Suspense fallback={fallbackBox}>
        <LoadedGlb url={url} />
      </Suspense>
    </GlbErrorBoundary>
  );
};
