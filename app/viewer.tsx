import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  Component,
  type ReactNode,
} from "react";
import { createPortal, Canvas, useThree, useFrame } from "@react-three/fiber";
import {
  useGLTF,
  OrbitControls,
  Decal,
  Center,
  ContactShadows,
  Resize,
  useProgress,
  Environment,
  Lightformer,
} from "@react-three/drei";
import {
  CanvasTexture,
  Color,
  Euler,
  Quaternion,
  Vector3,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  ACESFilmicToneMapping,
  NeutralToneMapping,
  Box3,
  LinearMipmapLinearFilter,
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
import { art, type Design, type Region } from "@/lib/model";
function Print({ d }: { d: Design }) {
  const texture = useMemo(() => {
    const el = document.createElement("canvas");
    el.width = 1024;
    el.height = 256;
    const ctx = el.getContext("2d")!;
    ctx.fillStyle = d.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (d.sticker) {
      ctx.save();
      ctx.translate(d.text || d.symbol ? 130 : 512, 128);
      ctx.rotate(((d.angle || 0) * Math.PI) / 180);
      const size = 2.18 * (d.scale ?? 1);
      ctx.scale(size, size);
      ctx.translate(-50, -50);
      ctx.fill(new Path2D(art[d.sticker]), "evenodd");
      ctx.restore();
    }
    const face = d.font === "Serif" ? "Georgia" : "Arial";
    const style = d.font === "Italic" || !d.font ? "italic 900 " : "900 ";
    ctx.font = style + "170px " + face;
    // Keep longer lettering inside the side panel without crushing its aspect ratio.
    const print = d.symbol + d.text.toUpperCase();
    const fontSize = Math.min(
      170,
      Math.max(106, (170 * 925) / Math.max(ctx.measureText(print).width, 1)),
    );
    ctx.font = style + fontSize + "px " + face;
    ctx.fillText(print, d.sticker ? 630 : 502, 134, d.sticker ? 685 : 910);
    const map = new CanvasTexture(el);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  }, [d]);
  useEffect(() => () => texture.dispose(), [texture]);
  const r = d.region;
  const orientation = r
    ? new Euler().setFromQuaternion(
        new Quaternion().setFromUnitVectors(
          new Vector3(0, 0, 1),
          new Vector3(...r.normal).normalize(),
        ),
      )
    : new Euler();
  const width = r?.width ?? 0.52;
  return (
    <Decal
      position={r?.point ?? [-0.61, -0.14, 0.3]}
      rotation={orientation}
      scale={[width, width * 0.27, width * 0.62]}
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
type ModelProps = {
  url: string;
  design?: Design;
  pick?: (r: Region) => void;
  /** Texture baked from real photos (turntable pipeline): lighting is already in it. */
  photo?: boolean;
};
function Model({ url, design, pick, photo }: ModelProps) {
  const { scene: source, nodes } = useGLTF(url, false, false);
  const scene = useMemo(() => {
    const copy = source.clone(true);
    copy.traverse((m) => {
      if (!(m instanceof Mesh)) return;
      if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
      if (m.material instanceof MeshStandardMaterial) {
        m.material = m.material.clone();
        m.material.color.multiply(new Color(design?.tint || "#ffffff"));
        // Photo-textured estimates read as plastic under raw lights; give them a
        // soft fabric response and crisp, mip-mapped texture sampling.
        m.material.envMapIntensity = 0.7;
        if (m.material.map) {
          m.material.map.minFilter = LinearMipmapLinearFilter;
          m.material.map.generateMipmaps = true;
          m.material.roughness = Math.max(m.material.roughness, 0.72);
          m.material.metalness = 0;
          if (photo) {
            // The photos already carry the studio light. Let most of the colour
            // come through as-is and keep only soft shading for depth cues.
            m.material.emissive = new Color("#ffffff").multiply(
              new Color(design?.tint || "#ffffff"),
            );
            m.material.emissiveMap = m.material.map;
            const detailed = !!m.material.normalMap && !!m.material.roughnessMap;
            m.material.emissiveIntensity = detailed ? 0.38 : 0.62;
            m.material.color.multiplyScalar(detailed ? 0.65 : 0.48);
            m.material.envMapIntensity = detailed ? 0.48 : 0.25;
            m.material.roughness = 0.9;
          }
        }
      }
    });
    return copy;
  }, [source, design?.tint, photo]);
  useEffect(
    () => () => {
      scene.traverse((m) => {
        if (m instanceof Mesh && m.material instanceof MeshStandardMaterial)
          m.material.dispose();
      });
    },
    [scene],
  );
  const bounds = useMemo(() => new Box3().setFromObject(scene), [scene]);
  const surface = design?.region
    ? scene.getObjectByName(design.region.mesh)
    : null;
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
        <primitive
          object={scene}
          onClick={
            pick
              ? (e: import("@react-three/fiber").ThreeEvent<MouseEvent>) => {
                  if (
                    e.delta > 4 ||
                    !(e.object instanceof Mesh) ||
                    !e.face ||
                    !e.object.name
                  )
                    return;
                  e.stopPropagation();
                  e.object.geometry.computeBoundingBox();
                  pick({
                    mesh: e.object.name,
                    point: e.object.worldToLocal(e.point.clone()).toArray(),
                    normal: e.face.normal.toArray(),
                    width:
                      e.object.geometry
                        .boundingBox!.getSize(new Vector3())
                        .length() * 0.18,
                  });
                }
              : undefined
          }
        />
        {surface instanceof Mesh &&
          design &&
          createPortal(<Print d={design} />, surface)}
      </Center>
      {url !== "/chicago.glb" && (
        <ContactShadows
          frames={1}
          position={[0, -(bounds.max.y - bounds.min.y) / 2 - 0.002, 0]}
          opacity={0.42}
          blur={2.6}
          far={(bounds.max.y - bounds.min.y) * 0.8}
          scale={
            Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) *
            1.7
          }
          resolution={1024}
        />
      )}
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
  pick,
  estimated = false,
  photo = false,
}: ModelProps & {
  fallback?: string;
  /** Photo-estimated mesh: keep the camera on the side it was built from. */
  estimated?: boolean;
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
            // Neutral keeps photo-baked colours true; ACES suits authored GLBs.
            toneMapping: photo ? NeutralToneMapping : ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
          camera={{ position: [0.15, 0.38, 3.7], fov: 34 }}
          fallback={<p>WebGL unavailable</p>}
        >
          <Turntable active={spin} />
          <hemisphereLight args={["#fffdfb", "#d9e1ea", light ? 1.1 : 0.45]} />
          <directionalLight
            position={[-2, 5, 4]}
            intensity={light ? 1.9 : 1.1}
          />
          <directionalLight
            position={[2, 2, -4]}
            intensity={light ? 1.2 : 0.6}
          />
          {/* Studio softbox reflections, generated locally (no HDR download). */}
          <Environment resolution={256} frames={1}>
            <Lightformer
              intensity={2.2}
              position={[0, 4, 2]}
              scale={[8, 2, 1]}
            />
            <Lightformer
              intensity={1.4}
              position={[-5, 1, 1]}
              rotation-y={Math.PI / 2}
              scale={[6, 3, 1]}
            />
            <Lightformer
              intensity={1.1}
              position={[5, 1, -1]}
              rotation-y={-Math.PI / 2}
              scale={[6, 3, 1]}
            />
            <Lightformer
              intensity={0.6}
              position={[0, -2, 3]}
              scale={[8, 1, 1]}
              color="#f3efe8"
            />
          </Environment>
          <Suspense fallback={null}>
            <Model url={url} design={design} pick={pick} photo={photo} />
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
            enablePan={!estimated}
            onStart={() => setSpin(false)}
            minDistance={estimated ? 2.4 : 1.2}
            maxDistance={estimated ? 5 : 6}
            {...(estimated
              ? {
                  minAzimuthAngle: -0.55,
                  maxAzimuthAngle: 0.55,
                  minPolarAngle: 1.2,
                  maxPolarAngle: 1.75,
                }
              : {})}
          />
        </Canvas>
      </Boundary>
      <Loading />
      <div className="viewerTools">
        {!estimated && (
          <button
            className="spin"
            aria-pressed={spin}
            aria-label={spin ? "Pause rotation" : "Start 360° rotation"}
            onClick={() => setSpin(!spin)}
          >
            {spin ? <Pause /> : <Rotate3D />}360°
          </button>
        )}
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
      <small>
        {estimated
          ? "Estimated from one photo · tilt to preview"
          : "Drag to rotate · Pinch or scroll to zoom"}
      </small>
    </div>
  );
}
