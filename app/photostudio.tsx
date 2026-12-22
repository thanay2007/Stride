import { useRef, useState, type CSSProperties } from "react";
import { art, type Design } from "@/lib/model";

const fonts: Record<string, CSSProperties> = {
  Italic: {
    fontFamily: "Archivo Variable, Arial, sans-serif",
    fontStyle: "italic",
    fontWeight: 900,
  },
  Block: {
    fontFamily: "Archivo Variable, Arial, sans-serif",
    fontWeight: 900,
    fontStretch: "115%",
  },
  Serif: { fontFamily: "Georgia, serif", fontWeight: 700 },
};
function light(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (
    ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255 >
    0.55
  );
}
/** The lettering and sticker as one vector print, shared by the studio and order views. */
function measure(d: Design) {
  const word = (d.symbol + d.text.toUpperCase()).trim();
  const sticker = d.sticker ? art[d.sticker] : "";
  const textX = sticker ? 118 : 0;
  const width = textX + (word ? Math.max(word.length, 2) * 62 : 0) || 100;
  // Size of the print as a share of the photo width before the user's scale.
  const share = Math.min(48, 8 + 3.4 * word.length + (sticker ? 9 : 0));
  return { word, sticker, textX, width, share };
}
export function PrintArt({ d }: { d: Design }) {
  const { word, sticker, textX, width } = measure(d);
  if (!word && !sticker) return null;
  return (
    <svg
      viewBox={`0 0 ${width} 100`}
      style={{ aspectRatio: width / 100 }}
      aria-hidden="true"
    >
      {sticker && <path d={sticker} fill={d.ink} fillRule="evenodd" />}
      {word && (
        <text
          x={textX}
          y="82"
          fontSize="92"
          fill={d.ink}
          textLength={width - textX}
          lengthAdjust="spacingAndGlyphs"
          style={fonts[d.font || "Italic"] || fonts.Italic}
        >
          {word}
        </text>
      )}
    </svg>
  );
}
/**
 * Personalisation on the product photo itself. Works for every product: the
 * cover is a transparent cut-out, so it doubles as a mask that keeps the tint
 * and the print on the shoe. Drag the print to move it.
 */
export default function PhotoStudio({
  src,
  design: d,
  move,
}: {
  src: string;
  design: Design;
  move?: (x: number, y: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ x: number; y: number } | null>(null);
  const [ratio, setRatio] = useState(1.5);
  const x = live?.x ?? d.x ?? 0.56,
    y = live?.y ?? d.y ?? 0.5;
  const mask: CSSProperties = {
    maskImage: `url("${src}")`,
    WebkitMaskImage: `url("${src}")`,
    maskSize: "100% 100%",
    WebkitMaskSize: "100% 100%",
  };
  const where = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.min(0.95, Math.max(0.05, (e.clientX - r.left) / r.width)),
      y: Math.min(0.95, Math.max(0.05, (e.clientY - r.top) / r.height)),
    };
  };
  return (
    <div className="photoStudio">
      <div className="shoeBox" ref={box} style={{ aspectRatio: ratio }}>
        <img
          src={src}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const i = e.currentTarget;
            if (i.naturalWidth) setRatio(i.naturalWidth / i.naturalHeight);
          }}
        />
        {d.tint.toLowerCase() !== "#ffffff" && (
          <div className="tint" style={{ ...mask, background: d.tint }} />
        )}
        <div className="printLayer" style={mask}>
          <div
            className={"print" + (move ? " movable" : "")}
            style={{
              left: x * 100 + "%",
              top: y * 100 + "%",
              width: measure(d).share * (d.scale ?? 1) + "%",
              transform: `translate(-50%, -50%) rotate(${d.angle || 0}deg)`,
              mixBlendMode: light(d.ink) ? "normal" : "multiply",
            }}
          >
            <PrintArt d={d} />
          </div>
        </div>
        {move && (
          <div
            className="handle"
            style={{
              left: x * 100 + "%",
              top: y * 100 + "%",
              width: measure(d).share * (d.scale ?? 1) + "%",
              aspectRatio: measure(d).width / 100,
              transform: `translate(-50%, -50%) rotate(${d.angle || 0}deg)`,
            }}
            role="slider"
            tabIndex={0}
            aria-label="Print position. Drag, or use the arrow keys."
            aria-valuetext={`${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`}
            onKeyDown={(e) => {
              const step = 0.02,
                k = e.key;
              if (!k.startsWith("Arrow")) return;
              e.preventDefault();
              move(
                Math.min(
                  0.95,
                  Math.max(
                    0.05,
                    x +
                      (k === "ArrowRight"
                        ? step
                        : k === "ArrowLeft"
                          ? -step
                          : 0),
                  ),
                ),
                Math.min(
                  0.95,
                  Math.max(
                    0.05,
                    y +
                      (k === "ArrowDown" ? step : k === "ArrowUp" ? -step : 0),
                  ),
                ),
              );
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setLive(where(e));
            }}
            onPointerMove={(e) => live && setLive(where(e))}
            onPointerUp={(e) => {
              const p = where(e);
              setLive(null);
              move(p.x, p.y);
            }}
          />
        )}
      </div>
      {move && <small>Drag the print to place it on the shoe</small>}
    </div>
  );
}
