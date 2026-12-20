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
import { money } from "@/lib/model";
import { link, useShop } from "./context";
import { Cards, Wish } from "./shop";
import { Marquee } from "./marquee";

function Hero() {
  const { products, campaigns } = useShop();
  const slides = campaigns.flatMap((c) =>
    products.filter((p) => p.id === c.id).map((p) => ({ ...c, p })),
  );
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
function Story() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    let clean = () => {},
      live = true;
    if (
      !matchMedia(
        "(min-width: 800px) and (prefers-reduced-motion: no-preference)",
      ).matches
    )
      return;
    Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(
      ([{ gsap }, { ScrollTrigger }]) => {
        if (!live) return;
        gsap.registerPlugin(ScrollTrigger);
        const ctx = gsap.context(() => {
          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: ref.current,
              start: "top top",
              end: "+=115%",
              pin: true,
              scrub: 0.55,
            },
          });
          tl.to(
            ".story img",
            { scale: 1.5, rotate: -24, xPercent: 14, duration: 1 },
            0,
          )
            .to(".story", { backgroundColor: "#cbff34", duration: 0.9 }, 0)
            .to(".story h2", { yPercent: -60, opacity: 0, duration: 0.5 }, 0)
            .from(".story div", { opacity: 0, y: 60, duration: 0.5 }, 0.55);
        }, ref);
        clean = () => ctx.revert();
      },
    );
    return () => {
      live = false;
      clean();
    };
  }, []);
  return (
    <section className="story" ref={ref}>
      <h2>Vaporfly</h2>
      <img loading="lazy" src="/volt.webp" alt="Volt Vaporfly 3" />
      <div>
        <h3>Race day in Volt.</h3>
        <p>Airy knit above. Springy foam below.</p>
        <a className="btn" href="/products/volt">
          Shop Vaporfly <ArrowUpRight />
        </a>
      </div>
    </section>
  );
}
export function Home() {
  const { products } = useShop(),
    [stop, setStop] = useState(false);
  const brands = [...new Set(products.map((p) => p.brand))];
  return (
    <>
      <Hero />
      <section className="wrap">
        <div className="row">
          <h2>New releases</h2>
          <a className="more" href="/new-releases">
            View all <ArrowUpRight />
          </a>
        </div>
        <Cards items={products.filter((p) => p.fresh).slice(0, 4)} />
      </section>
      <div className="brandRail">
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
      {products.some((p) => p.id === "volt") && <Story />}
      <section className="wrap">
        <div className="row">
          <h2>On sale</h2>
          <a className="more" href="/sale">
            All offers <ArrowUpRight />
          </a>
        </div>
        <Cards
          items={products.filter((p) => p.original > p.price).slice(0, 4)}
        />
      </section>
      {products.some((p) => p.id === "studio") && (
        <a className="studioBanner" href="/customize">
          <div>
            <h2>STRIDE Studio</h2>
            <p>Put your mark on a pair in 3D.</p>
            <span className="btn white">
              Start designing <ArrowUpRight />
            </span>
          </div>
          <img loading="lazy" alt="Studio sample" src="/studio.webp" />
        </a>
      )}
      <section className="wrap">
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
    </>
  );
}
