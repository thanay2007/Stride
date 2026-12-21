export type Region = {
  mesh: string;
  point: [number, number, number];
  normal: [number, number, number];
  width: number;
};
export type Product = {
  sku: string | null;
  external_id: string | null;
  fit: string;
  released: string | null;
  synced: string | null;
  kind: string | null;
  region: Region | null;
  id: string;
  name: string;
  brand: string;
  price: number;
  original: number;
  category: string;
  color: string;
  description: string;
  image: string;
  gallery: string[];
  fresh: number;
  published: number;
  model: string | null;
  /** StockX 360 frame template ("…img{n}.jpg|36"). Null derives it from the gallery. */
  spin?: string | null;
  stock: Record<string, number>;
};
export const art = {
  Bolt: "M56 3 10 57H42L30 98 92 38H59L73 3Z",
  Orbit:
    "M50 8a42 42 0 1 0 0 84 42 42 0 1 0 0-84 M50 26a24 24 0 1 1 0 48 24 24 0 1 1 0-48 M5 62 89 17 95 28 11 74Z",
  Star: "M50 2 62 35 98 36 70 58 80 94 50 72 20 94 30 58 2 36 38 35Z",
  Stride: "M4 80 34 20H54L24 80ZM34 80 64 20H84L54 80ZM64 80 85 38H99L78 80Z",
  Peak: "M3 80 31 27 46 51 65 12 98 80H78L64 51 46 86 32 61 22 80Z",
  Bloom:
    "M50 35C13-20 87-20 50 35C100-10 117 60 63 48C127 71 71 118 57 62C65 123 6 93 39 60C-4 97-16 26 36 48C-14 12 43-13 50 35Z",
};
export type Sticker = keyof typeof art;
export const defaultStickers = Object.keys(art) as Sticker[];
export type HomeSettings = {
  featured: string[];
  story: string;
  heading: string;
  banner: string;
  sections: string[];
};
export const homeDefault: HomeSettings = {
  featured: [],
  story: "",
  heading: "In focus",
  banner: "",
  sections: ["Featured", "Brands", "Story", "Sale", "Studio", "Activities"],
};
export type Offer = {
  code: string;
  minimum: number;
  percent: number;
  active: number;
};
export type Design = {
  product?: string;
  sticker?: Sticker;
  scale?: number;
  angle?: number;
  font?: string;
  region?: Region;
  /** Photo studio placement as a fraction of the photo width and height. */
  x?: number;
  y?: number;
  text: string;
  ink: string;
  tint: string;
  symbol: string;
  version: string;
};
export type Line = { id: string; size: number; qty: number; design?: Design };
export type State = { cart: Line[]; wish: string[]; saved: Design[] };
export type User = { email: string; name: string; admin: number };
export type Address = {
  id: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  pin: string;
};
export type Order = {
  shipping: number;
  billing: string | null;
  tracking: string | null;
  discount: number;
  coupon: string | null;
  id: string;
  total: number;
  items: (Line & { name: string; price: number; image: string })[];
  address: string;
  email: string;
  status: string;
  payment: string;
  created: string;
};
export type Campaign = { id: string; title: string; hue: number };
export type Message = {
  id: number;
  email: string;
  body: string;
  status: string;
};
export type Asset = {
  id: string;
  product: string;
  status: string;
  detail: string;
  kind: string;
  created: string;
  /** Reconstruction pipeline that built the job (2 = turntable pipeline v2). */
  pipeline?: number | null;
};
/** Current turntable pipeline. Spin models built by an older one can be rebuilt. */
export const PIPELINE = 2;
/** Products with a StockX turntable that have no current-pipeline 3D job. */
export function needsSpinBuild(
  p: Pick<Product, "id" | "spin" | "gallery">,
  assets: Pick<Asset, "product" | "kind" | "status" | "pipeline">[],
) {
  return (
    spinFrames(p).length >= 12 &&
    !assets.some(
      (a) =>
        a.product === p.id &&
        a.kind === "Spin" &&
        Number(a.pipeline || 1) >= PIPELINE &&
        !["Failed", "Rejected", "Cancelled"].includes(a.status),
    )
  );
}
export type Store = {
  addresses: Address[];
  draft: Campaign[] | null;
  home: HomeSettings;
  draftHome: HomeSettings | null;
  stickers: Sticker[];
  offers: Offer[];
  audit: { actor: string; action: string; target: string; created: string }[];
  packet: boolean;

  products: Product[];
  user: User | null;
  state: State;
  campaigns: Campaign[];
  orders: Order[];
  messages: Message[];
  assets: Asset[];
  path: string;
  query: Record<string, string>;
  online: boolean;
};
export const money = (amount: number) => "₹" + amount.toLocaleString("en-IN");
export const sizes = [4, 5, 6, 7, 8, 9, 10, 11, 12];
export const fee = 750;
export const baseDesign: Design = {
  text: "",
  ink: "#191919",
  symbol: "",
  tint: "#ffffff",
  version: "studio-v1",
  scale: 1,
  angle: 0,
  font: "Italic",
};
export const statuses = [
  "Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Delivered",
];
export const photoVersion = "photo-v1";
const frame = /^(https:\/\/images\.stockx\.com\/360\/[^?#]+\/img)\d{2}\.jpg/;
/** Every product photographed on a StockX turntable gets a real 360° photo spin. */
export function spinFrames(p: Pick<Product, "spin" | "gallery">, width = 900) {
  let template = "",
    count = 36;
  if (p.spin) {
    const [t, n] = p.spin.split("|");
    template = t;
    count = Number(n) || 36;
  } else {
    const match = p.gallery.map((src) => frame.exec(src)).find(Boolean);
    if (match) template = match[1] + "{n}.jpg";
  }
  if (!template.startsWith("https://images.stockx.com/360/")) return [];
  return Array.from(
    { length: Math.min(count, 72) },
    (_, i) =>
      template.replace("{n}", String(i + 1).padStart(2, "0")) +
      "?fm=webp&auto=compress&q=88&w=" +
      width,
  );
}
/** Everything in the catalogue can be personalised on its product photo. */
export const photoDesign = (product: string): Design => ({
  ...baseDesign,
  product,
  version: photoVersion,
  ink: "#ff5a1f",
  x: 0.56,
  y: 0.5,
});
export const unit = (price: number, l: Line) => price + (l.design ? fee : 0);
