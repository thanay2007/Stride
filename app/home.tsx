import { useState, useRef, useEffect } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Pause,
  Play,
  MoveUpRight,
} from "lucide-react";
import {
  defaultStickers,
  heroTitle,
  money,
  slideTitle,
  type Product,
} from "@/lib/model";
import { link, useShop } from "./context";
import { Cards, Wish } from "./shop";
import { Marquee } from "./marquee";

function Hero() {
  const { products, campaigns } = useShop();
  const slides = campaigns.flatMap((c) =>
    products
      .filter((p) => p.id === c.id)
      .map((p) => ({ ...c, title: slideTitle(c, p.name), p })),
  );
  if (!slides.length)
    for (const p of products.slice(0, 4))
      slides.push({ p, id: p.id, title: heroTitle(p.name), hue: 0 });
  const [index, setIndex] = useState(0),
    [direction, setDirection] = useState(1);
  const [paused, pause] = useState(false);
  const start = useRef(0),
    reduced = useReducedMotion();
  if (!slides.length)
    return (
      <section className="hero center">
        <a href="/shop" className="btn white">
          Shop all footwear
        </a>
      </section>
    );
  const { title, hue, p } = slides[index];
  function move(d: number) {
    setDirection(d);
    setIndex((i) => (i + d + slides.length) % slides.length);
  }
  return (
    <section
      className={"hero " + (paused ? "paused" : "")}
      aria-label="Featured releases"
      aria-roledescription="carousel"
      onTouchStart={(e) => (start.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = start.current - e.changedTouches[0].clientX;
        if (Math.abs(d) > 55) move(Math.sign(d));
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") move(1);
        if (e.key === "ArrowLeft") move(-1);
      }}
    >
      <div className="stage" style={{ filter: "hue-rotate(" + hue + "deg)" }} />
      <div className="art" key={index}>
        <h1 aria-label={title}>
          <svg viewBox="0 0 1100 240" aria-hidden="true">
            <text
              textAnchor="middle"
              x="550"
              y="196"
              textLength="1050"
              lengthAdjust="spacingAndGlyphs"
            >
              {title.toUpperCase()}
            </text>
          </svg>
        </h1>
        <a href={link(p.id)} className="floating" aria-label={"View " + p.name}>
          <motion.img
            src={p.image}
            alt={p.color}
            fetchPriority="high"
            initial={
              reduced
                ? false
                : { x: direction * 90, rotate: direction * 9, scale: 0.89 }
            }
            animate={{ x: 0, rotate: 0, scale: 1 }}
            transition={{ duration: 0.8, ease: [0.18, 1, 0.28, 1] }}
          />
        </a>
      </div>
      <div className="heroBottom">
        <div aria-live="polite" className="feature">
          <a href={link(p.id)}>{p.name}</a>
          <span>{money(p.price)}</span>
        </div>
        {slides.length > 1 && (
          <div className="controls">
            <button
              className="ring"
              aria-label="Previous release"
              onClick={() => move(-1)}
            >
              <ArrowLeft />
            </button>
            <div className="counter">
              0{index + 1}
              <div className="track">
                {slides.map((s, i) => (
                  <button
                    key={i}
                    aria-label={"Show " + s.title}
                    aria-current={i === index}
                    onClick={() => move(i - index)}
                  />
                ))}
              </div>
              <span>0{slides.length}</span>
            </div>
            <button
              className="ring"
              aria-label="Next release"
              onClick={() => move(1)}
            >
              <ArrowRight />
            </button>
          </div>
        )}
        <div className="heroActions">
          <Wish p={p} />
          <a className="btn white" href={link(p.id)}>
            Shop now <MoveUpRight size={21} />
          </a>
        </div>
      </div>
      <button
        className="pause"
        onClick={() => pause(!paused)}
        aria-label={paused ? "Resume motion" : "Pause motion"}
      >
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
    </section>
  );
}
/** Pick the most saturated colour in the product photo for the section glow. */
function useAccent(src: string) {
  const [accent, set] = useState("#7d8796");
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 40;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 40, 40);
        const d = ctx.getImageData(0, 0, 40, 40).data;
        // Bucket saturated pixels by hue and take the largest bucket, so a
        // small gum sole does not outvote a blue upper.
        const buckets = new Map<
          number,
          { n: number; r: number; g: number; b: number }
        >();
        let best = 0,
          pick = "";
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 200) continue;
          const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
          const max = Math.max(r, g, b),
            min = Math.min(r, g, b);
          if (max - min < 45 || max < 50) continue;
          const h =
            max === r
              ? ((g - b) / (max - min) + 6) % 6
              : max === g
                ? (b - r) / (max - min) + 2
                : (r - g) / (max - min) + 4;
          const key = Math.round(h * 2);
          const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
          e.n++;
          e.r += r;
          e.g += g;
          e.b += b;
          buckets.set(key, e);
        }
        for (const e of buckets.values())
          if (e.n > best) {
            best = e.n;
            pick = `rgb(${Math.round(e.r / e.n)} ${Math.round(e.g / e.n)} ${Math.round(e.b / e.n)})`;
          }
        if (best > 12) set(pick);
      } catch {
        /* Cross-origin photo: keep the neutral glow. */
      }
    };
  }, [src]);
  return accent;
}
function Story({ p }: { p: Product }) {
  const ref = useRef<HTMLElement>(null);
  const accent = useAccent(p.image);
  useEffect(() => {
    let clean = () => {},
      live = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(
      ([{ gsap }, { ScrollTrigger }]) => {
        if (!live || !ref.current) return;
        gsap.registerPlugin(ScrollTrigger);
        const mm = gsap.matchMedia(ref.current);
        mm.add("(min-width: 800px)", () => {
          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: {
              trigger: ref.current,
              start: "top top",
              end: "+=110%",
              pin: true,
              scrub: 0.8,
            },
          });
          // Start centred over the brand word, then clear the word away and
          // park the shoe on the right so the details card never covers it.
          tl.fromTo(
            ".storyShoe",
            { rotate: -16, scale: 0.92, xPercent: 0, yPercent: 0 },
            {
              rotate: -7,
              scale: 0.88,
              xPercent: 30,
              yPercent: -6,
              duration: 0.7,
            },
            0,
          )
            .to("h2", { xPercent: -18, opacity: 0, duration: 0.45 }, 0)
            .fromTo(
              ".glow",
              { scale: 0.8, opacity: 0.55, xPercent: 0 },
              { scale: 1.05, opacity: 0.9, xPercent: 18, duration: 0.7 },
              0,
            )
            .fromTo(
              ".storyCard",
              { opacity: 0, x: -40 },
              { opacity: 1, x: 0, duration: 0.35 },
              0.5,
            );
        });
        // Phones keep native scroll (no pinning): the shoe swings in from the
        // left as the section rises, the brand word drifts across behind it and
        // the details card lifts in once the shoe has landed.
        mm.add("(max-width: 799px)", () => {
          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: {
              trigger: ref.current,
              start: "top 92%",
              end: "center 55%",
              scrub: 0.6,
            },
          });
          tl.fromTo(
            ".storyShoe",
            {
              xPercent: -55,
              yPercent: 18,
              rotate: -34,
              scale: 0.72,
              opacity: 0,
            },
            {
              xPercent: 0,
              yPercent: 0,
              rotate: -10,
              scale: 1,
              opacity: 1,
              duration: 0.7,
              ease: "power2.out",
            },
            0,
          )
            .fromTo(
              "h2",
              { xPercent: 28, opacity: 0.2 },
              { xPercent: -6, opacity: 1, duration: 1 },
              0,
            )
            .fromTo(
              ".glow",
              { scale: 0.5, opacity: 0.2 },
              { scale: 1.1, opacity: 0.85, duration: 0.8 },
              0,
            )
            .fromTo(
              ".storyCard",
              { y: 70, opacity: 0 },
              { y: 0, opacity: 1, duration: 0.35, ease: "power2.out" },
              0.6,
            );
          // Tilt the shoe with the scroll once it has landed.
          gsap.to(".storyShoe", {
            rotate: 2,
            yPercent: -8,
            ease: "none",
            immediateRender: false,
            scrollTrigger: {
              trigger: ref.current,
              start: "center 55%",
              end: "bottom top",
              scrub: 0.8,
            },
          });
        });
        clean = () => mm.revert();
      },
    );
    return () => {
      live = false;
      clean();
    };
  }, []);
  return (
    <section
      className="story"
      ref={ref}
      style={{ ["--accent" as string]: accent }}
    >
      <div className="glow" aria-hidden="true" />
      <h2
        aria-hidden="true"
        style={{
          fontSize: Math.min(21, 100 / Math.max(p.brand.length, 4)) + "vw",
        }}
      >
        {p.brand}
      </h2>
      <div className="storyShoe">
        <img loading="lazy" src={p.image} alt={p.name} />
        <i aria-hidden="true" />
      </div>
      <div className="storyCard">
        <span className="eyebrow">In focus · {p.brand}</span>
        <h3>{p.name}</h3>
        <p>
          {p.color} · <b>{money(p.price)}</b>
        </p>
        <div className="actions">
          <a className="btn" href={link(p.id)}>
            View pair <ArrowUpRight />
          </a>
          <a className="more" href={link(p.id) + "?customize=1"}>
            Customise it
          </a>
        </div>
      </div>
    </section>
  );
}
export function Home() {
  const { products, home } = useShop(),
    [stop, setStop] = useState(false);
  const brands = [...new Set(products.map((p) => p.brand))];
  const selected = home.featured.flatMap((id) =>
    products.filter((p) => p.id === id),
  );
  const featured = selected.length
    ? selected
    : products
        .filter((p) => p.fresh)
        .concat(products.filter((p) => !p.fresh))
        .slice(0, 4);
  const sale = products.filter((p) => p.original > p.price).slice(0, 4);
  const story = products.find((p) => p.id === home.story) || featured[0];
  const studio = featured[0] || products[0];
  return (
    <>
      <Hero />
      {home.banner && (
        <a className="saleBanner" href="/sale">
          {home.banner}
          <ArrowUpRight />
        </a>
      )}
      {home.sections.map((section) => {
        switch (section) {
          case "Featured":
            return featured.length ? (
              <section key={section} className="wrap">
                <div className="row">
                  <h2>{home.heading}</h2>
                  <a className="more" href="/shop">
                    View all <ArrowUpRight />
                  </a>
                </div>
                <Cards items={featured} />
              </section>
            ) : null;
          case "Brands":
            return brands.length ? (
              <div key={section} className="brandRail">
                <Marquee pauseOnHover className={stop ? "stopped" : ""}>
                  {brands.map((b) => (
                    <a key={b} href={"/brands/" + encodeURIComponent(b)}>
                      {b}
                    </a>
                  ))}
                </Marquee>
                <button
                  aria-label={stop ? "Play brands" : "Pause brands"}
                  onClick={() => setStop(!stop)}
                >
                  {stop ? <Play /> : <Pause />}
                </button>
              </div>
            ) : null;
          case "Story":
            return story ? <Story key={section} p={story} /> : null;
          case "Sale":
            return sale.length ? (
              <section className="wrap" key={section}>
                <div className="row">
                  <h2>On sale</h2>
                  <a className="more" href="/sale">
                    All offers <ArrowUpRight />
                  </a>
                </div>
                <Cards items={sale} />
              </section>
            ) : null;
          case "Studio":
            return studio ? (
              <section key={section} className="studioBanner">
                <div className="studioCopy">
                  <span className="eyebrow">STRIDE Studio</span>
                  <h2>Make any pair yours.</h2>
                  <p>
                    Add lettering, stickers and a colour tint to any shoe in the
                    store, drag the print into place, then check every angle in
                    360°.
                  </p>
                  <ul>
                    <li>Lettering in 3 typefaces</li>
                    <li>{defaultStickers.length} sticker designs</li>
                    <li>Fabric tint</li>
                    <li>360° preview</li>
                  </ul>
                  <div className="actions">
                    <a
                      className="btn white"
                      href={link(studio.id) + "?customize=1"}
                    >
                      Start designing <ArrowUpRight />
                    </a>
                    <a className="more" href="/shop">
                      Choose a pair
                    </a>
                  </div>
                </div>
                <div className="studioArt">
                  <img
                    loading="lazy"
                    alt="An unbranded sneaker being personalised with lettering and stickers"
                    src="/stride-studio-hero.webp"
                  />
                </div>
              </section>
            ) : null;
          case "Activities":
            return (
              <section className="wrap" key={section}>
                <h2>Shop by activity</h2>
                {[...new Set(products.map((p) => p.category))].map((c) => (
                  <a
                    className="category"
                    key={c}
                    href={"/collections/" + encodeURIComponent(c)}
                  >
                    {c}
                    <ArrowUpRight />
                  </a>
                ))}
              </section>
            );
        }
      })}
    </>
  );
}
