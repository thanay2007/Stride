import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  Pause,
  Rotate3D,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

/**
 * Photographic 360° view built from a StockX turntable (usually 36 frames).
 * Real photographs, so it stays sharp at any zoom level, unlike a mesh
 * estimated from a single side photo.
 */
export default function Spin({
  frames,
  alt,
}: {
  frames: string[];
  alt: string;
}) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    images = useRef<HTMLImageElement[]>([]);
  const [loaded, setLoaded] = useState(0),
    [index, setIndex] = useState(0),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [auto, setAuto] = useState(true);
  const drag = useRef<{
    x: number;
    y: number;
    index: number;
    pan: { x: number; y: number };
  } | null>(null);
  const ready = loaded >= frames.length;

  // Preload every frame. Frame 1 is shown as soon as it decodes.
  useEffect(() => {
    let live = true;
    images.current = frames.map((src) => {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      const done = () => live && setLoaded((n) => n + 1);
      img.decode().then(done, done);
      return img;
    });
    return () => {
      live = false;
    };
  }, [frames]);

  // One slow turn once everything has loaded, then rest. Respect reduced motion.
  useEffect(() => {
    if (
      !ready ||
      !auto ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let raf = 0,
      last = performance.now(),
      acc = 0;
    const step = (t: number) => {
      acc += (t - last) / 1000;
      last = t;
      if (acc > 1 / 14) {
        acc = 0;
        setIndex((i) => (i + 1) % frames.length);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [ready, auto, frames.length]);

  // Draw the current frame at device resolution. White studio backdrops are
  // multiplied into the stage colour by CSS, so the shoe floats on the page.
  useEffect(() => {
    const el = canvas.current,
      wrap = box.current;
    if (!el || !wrap) return;
    const draw = () => {
      const img = images.current[index];
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = wrap.clientWidth,
        h = wrap.clientHeight;
      if (el.width !== Math.round(w * dpr)) el.width = Math.round(w * dpr);
      if (el.height !== Math.round(h * dpr)) el.height = Math.round(h * dpr);
      const ctx = el.getContext("2d")!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, el.width, el.height);
      if (!img?.complete || !img.naturalWidth) return;
      const fit =
        Math.min(
          (w * 0.92) / img.naturalWidth,
          (h * 0.86) / img.naturalHeight,
        ) * zoom;
      const dw = img.naturalWidth * fit,
        dh = img.naturalHeight * fit;
      ctx.imageSmoothingQuality = "high";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(img, (w - dw) / 2 + pan.x, (h - dh) / 2 + pan.y, dw, dh);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [index, zoom, pan, loaded]);

  const turn = (n: number) =>
    setIndex(
      (i) => (((i + n) % frames.length) + frames.length) % frames.length,
    );
  const scale = (f: number) => {
    const z = Math.min(3, Math.max(1, zoom * f));
    setZoom(z);
    if (z === 1) setPan({ x: 0, y: 0 });
  };
  return (
    <div
      className="spin360"
      ref={box}
      tabIndex={0}
      role="img"
      aria-label={alt + ", 360° view. Drag or use the arrow keys to rotate."}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") turn(1);
        if (e.key === "ArrowLeft") turn(-1);
      }}
      onPointerDown={(e) => {
        setAuto(false);
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, index, pan };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y;
        if (zoom > 1) setPan({ x: d.pan.x + dx, y: d.pan.y + dy });
        else {
          // About one full turn per container width.
          const step = (box.current!.clientWidth || 600) / frames.length;
          const n = Math.round(-dx / step);
          setIndex(
            (((d.index + n) % frames.length) + frames.length) % frames.length,
          );
        }
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => scale(zoom > 1 ? 0 : 2)}
    >
      <canvas ref={canvas} />
      {!ready && (
        <div className="spinLoad" role="status">
          <i style={{ ["--p" as string]: loaded / frames.length }} />
          Loading 360° · {Math.round((loaded / frames.length) * 100)}%
        </div>
      )}
      <div className="viewerTools" onPointerDown={(e) => e.stopPropagation()}>
        <button
          className="spin"
          aria-pressed={auto}
          aria-label={auto ? "Pause rotation" : "Rotate"}
          onClick={() => setAuto(!auto)}
        >
          {auto ? <Pause /> : <Rotate3D />}360°
        </button>
        <button aria-label="Zoom in" onClick={() => scale(1.35)}>
          <ZoomIn />
        </button>
        <button aria-label="Zoom out" onClick={() => scale(0.74)}>
          <ZoomOut />
        </button>
        <button
          aria-label="Reset view"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
            setIndex(0);
          }}
        >
          <RotateCcw />
        </button>
        <button
          aria-label="Fullscreen"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : box.current?.requestFullscreen?.()
          }
        >
          <Maximize />
        </button>
      </div>
      <input
        className="scrub"
        type="range"
        min={0}
        max={frames.length - 1}
        value={index}
        aria-label="Rotate the shoe"
        onPointerDown={(e) => {
          e.stopPropagation();
          setAuto(false);
        }}
        onChange={(e) => setIndex(+e.target.value)}
      />
      <small>Drag to rotate · Double-click to zoom</small>
    </div>
  );
}
