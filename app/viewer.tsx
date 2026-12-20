import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  Component,
  type ReactNode,
} from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import {
  useGLTF,
  OrbitControls,
  Decal,
  Center,
  ContactShadows,
  Resize,
  useProgress,
} from "@react-three/drei";
import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import {
  RotateCcw,
  Maximize,
  Sun,
  ZoomIn,
  ZoomOut,
  Rotate3D,
  Pause,
} from "lucide-react";
import type { OrbitControls as Orbit } from "three-stdlib";
import type { Design } from "@/lib/model";
function Print({ d }: { d: Design }) {
  const texture = useMemo(() => {
    const el = document.createElement("canvas");
    el.width = 1024;
    el.height = 256;
    const ctx = el.getContext("2d")!;
    ctx.fillStyle = d.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "italic 900 170px Arial";
    // Keep longer lettering inside the side panel without crushing its aspect ratio.
    const print = d.symbol + d.text.toUpperCase();
    const fontSize = Math.min(
      170,
      Math.max(106, (170 * 925) / Math.max(ctx.measureText(print).width, 1)),
    );
    ctx.font = "italic 900 " + fontSize + "px Arial";
    ctx.fillText(print, 502, 134, 910);
    const map = new CanvasTexture(el);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  }, [d]);
  useEffect(() => () => texture.dispose(), [texture]);
  // Local coordinates on the lateral heel, below the collar and behind both straps.
  return (
    <Decal
      position={[-0.61, -0.14, 0.3]}
      rotation={[0, 0, 0]}
      scale={[0.52, 0.14, 0.32]}
    >
      <meshBasicMaterial
        transparent
        map={texture}
        polygonOffset
        polygonOffsetFactor={-4}
        depthWrite={false}
      />
    </Decal>
  );
}
function Model({ url, design }: { url: string; design?: Design }) {
  const { scene, nodes } = useGLTF(url, false, false);
  const renderer = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const samples = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      for (const mat of [object.material].flat()) {
        for (const texture of [
          mat.map,
          mat.normalMap,
          mat.aoMap,
          mat.roughnessMap,
        ]) {
          if (!texture || texture.anisotropy === samples) continue;
          texture.anisotropy = samples;
          texture.needsUpdate = true;
        }
      }
    });
    invalidate();
  }, [scene, renderer, invalidate]);
  const shoe = nodes.Shoe as Mesh;
  if (url === "/studio.glb") {
    const m = shoe.material as MeshStandardMaterial;
    return (
      <mesh geometry={shoe.geometry}>
        <meshStandardMaterial
          map={m.map}
          normalMap={m.normalMap}
          normalScale={[1.25, 1.25]}
          aoMap={m.aoMap}
          roughnessMap={m.roughnessMap}
          roughness={0.96}
          color={design?.tint || "white"}
        />
        {design && <Print d={design} />}
      </mesh>
    );
  }
  return (
    <Resize scale={url === "/chicago.glb" ? 1.87 : 2.2}>
      <Center>
        <primitive object={scene} />
      </Center>
    </Resize>
  );
}
class Boundary extends Component<{ children: ReactNode; fallback?: string }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div>
        {this.props.fallback && <img src={this.props.fallback} alt="Product" />}
        3D preview unavailable
      </div>
    ) : (
      this.props.children
    );
  }
}
function Loading() {
  const active = useProgress((s) => s.active);
  return active ? (
    <span role="status" style={{ position: "absolute", top: 18, left: 18 }}>
      Loading 3D…
    </span>
  ) : null;
}
function Turntable({ active }: { active: boolean }) {
  const orbit = useThree((s) => s.controls) as Orbit | null;
  useFrame(({ camera }, dt) => {
    if (!active || !orbit) return;
    const v = camera.position.sub(orbit.target);
    const angle = (Math.min(dt, 0.1) * Math.PI) / 6;
    const x = v.x * Math.cos(angle) + v.z * Math.sin(angle);
    const z = v.z * Math.cos(angle) - v.x * Math.sin(angle);
    v.set(x, v.y, z).add(orbit.target);
    orbit.update();
  }, -2);
  return null;
}
export default function Viewer({
  url,
  design,
  fallback,
}: {
  url: string;
  design?: Design;
  fallback?: string;
}) {
  const ref = useRef<HTMLDivElement>(null),
    controls = useRef<Orbit>(null),
    [spin, setSpin] = useState(false),
    [dpr, setDpr] = useState(2),
    [light, bright] = useState(true);
  useEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() => {
      const budget = Math.sqrt(
        6500000 / Math.max(1, el.clientWidth * el.clientHeight),
      );
      setDpr(
        Math.max(1, Math.min(budget, 3, Math.max(2, window.devicePixelRatio))),
      );
    });
    observer.observe(el);
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setSpin(false);
    });
    visibility.observe(el);
    return () => {
      observer.disconnect();
      visibility.disconnect();
    };
  }, []);
  function zoom(factor: number) {
    const orbit = controls.current;
    if (!orbit) return;
    const position = orbit.object.position;
    position.sub(orbit.target).multiplyScalar(factor).add(orbit.target);
    orbit.update();
  }
  return (
    <div className="viewer" ref={ref}>
      <Boundary fallback={fallback}>
        <Canvas
          frameloop={spin ? "always" : "demand"}
          dpr={dpr}
          gl={{
            alpha: true,
            antialias: true,
            powerPreference: "high-performance",
          }}
          camera={{ position: [0.15, 0.38, 3.7], fov: 34 }}
          fallback={<p>WebGL unavailable</p>}
        >
          <Turntable active={spin} />
          <hemisphereLight args={["#fffdfb", "#d9e1ea", light ? 1.65 : 0.7]} />
          <directionalLight position={[-2, 5, 4]} intensity={2.45} />
          <directionalLight position={[2, 2, -4]} intensity={2} />
          <Suspense fallback={null}>
            <Model url={url} design={design} />
            {(url === "/studio.glb" || url === "/chicago.glb") && (
              <ContactShadows
                frames={1}
                position={[0, url === "/studio.glb" ? -0.52 : -0.66, 0]}
                opacity={0.46}
                blur={2.2}
                far={0.55}
                scale={3.6}
                resolution={512}
              />
            )}
          </Suspense>
          <OrbitControls
            ref={controls}
            makeDefault
            enablePan
            onStart={() => setSpin(false)}
            minDistance={1.2}
            maxDistance={6}
          />
        </Canvas>
      </Boundary>
      <Loading />
      <div className="viewerTools">
        <button
          className="spin"
          aria-pressed={spin}
          aria-label={spin ? "Pause rotation" : "Start 360° rotation"}
          onClick={() => setSpin(!spin)}
        >
          {spin ? <Pause /> : <Rotate3D />}360°
        </button>
        <button aria-label="Zoom in" onClick={() => zoom(0.78)}>
          <ZoomIn />
        </button>
        <button aria-label="Zoom out" onClick={() => zoom(1.28)}>
          <ZoomOut />
        </button>
        <button
          aria-label="Reset camera"
          onClick={() => {
            setSpin(false);
            controls.current?.reset();
          }}
        >
          <RotateCcw />
        </button>
        <button aria-label="Change lighting" onClick={() => bright(!light)}>
          <Sun />
        </button>
        <button
          aria-label="Fullscreen"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : ref.current?.requestFullscreen?.()
          }
        >
          <Maximize />
        </button>
      </div>
      <small>Drag to rotate · Pinch or scroll to zoom</small>
    </div>
  );
}
