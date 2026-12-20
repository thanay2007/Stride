export type Product = {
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
  stock: Record<string, number>;
  rating: number;
  reviews: number;
};
export type Design = {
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
export type Review = { name: string; stars: number; body: string };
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
};
export type Store = {
  addresses: Address[];
  draft: Campaign[] | null;
  products: Product[];
  user: User | null;
  state: State;
  campaigns: Campaign[];
  orders: Order[];
  reviews: Review[];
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
};
export const statuses = [
  "Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Delivered",
];
export const unit = (price: number, l: Line) => price + (l.design ? fee : 0);
