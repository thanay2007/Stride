export const seed: [
  string,
  string,
  string,
  number,
  number,
  string,
  string,
  string,
][] = [
  [
    "chicago",
    "Jordan",
    "Air Jordan 1 Retro High OG",
    16995,
    0,
    "Basketball",
    "Chicago • Red / White / Black",
    "Red leather panels frame the white toe box and a black Swoosh. A padded high collar and a stitched cupsole keep the original court silhouette intact.",
  ],
  [
    "air-max",
    "Nike",
    "Air Max 1",
    12795,
    0,
    "Lifestyle",
    "Royal blue / White",
    "Soft suede meets airy mesh over a visible heel cushion. A saturated blue mudguard wraps all the way around the toe.",
  ],
  [
    "samba",
    "Adidas",
    "Samba OG",
    10999,
    0,
    "Lifestyle",
    "Black / Gum",
    "Smooth black leather, a soft suede T-toe and a low gum sole. An indoor football shape that sits close to the pavement.",
  ],
  [
    "530",
    "New Balance",
    "530",
    8999,
    10999,
    "Running",
    "Silver / White",
    "Open mesh under metallic overlays keeps this throwback runner light. A sculpted midsole softens the landing.",
  ],
  [
    "volt",
    "Nike",
    "Vaporfly 3",
    20795,
    0,
    "Running",
    "Volt / Black",
    "An airy knit upper and high stack of springy foam for fast road sessions. Finished in high-visibility lime.",
  ],
  [
    "speedcat",
    "Puma",
    "Speedcat OG",
    7999,
    9999,
    "Lifestyle",
    "Blue / White",
    "A close-fitting suede driving shoe with a low rubber sole and a contrasting white Formstrip.",
  ],
  [
    "kayano",
    "ASICS",
    "GEL-Kayano 14",
    13999,
    0,
    "Running",
    "Silver / Black",
    "Layered mesh, reflective silver panels and exposed cushioning give this technical runner its distinctive profile.",
  ],
  [
    "force",
    "Nike",
    "Air Force 1 ’07",
    7495,
    0,
    "Basketball",
    "Triple white",
    "Perforated leather and a clean tonal sole make this low top easy to pair. The padded collar sits just below the ankle.",
  ],
  [
    "gazelle",
    "Adidas",
    "Gazelle",
    7499,
    9999,
    "Lifestyle",
    "Forest green / Gum",
    "A rich green suede upper with serrated stripes, a soft tongue and a flexible gum outsole.",
  ],
  [
    "rose",
    "Jordan",
    "Air Jordan 1 Low",
    8995,
    0,
    "Basketball",
    "Rose pink / White",
    "Soft pink overlays bring a lighter finish to the original court lines. The low collar leaves room to move.",
  ],
  [
    "studio",
    "STRIDE Studio",
    "Studio Runner",
    6995,
    0,
    "Custom",
    "Ocean blue / White",
    "Experiment with colour, symbols and lettering on the Shopify sample mesh. Designs are digital previews only.",
  ],
];
export const campaigns = [
  { id: "chicago", title: "Air Jordan", hue: 0, custom: true },
  { id: "air-max", title: "Air Max", hue: 228, custom: true },
  { id: "volt", title: "Vaporfly", hue: 78, custom: true },
  { id: "samba", title: "Samba", hue: 26, custom: true },
];

import { DatabaseSync } from "node:sqlite";
import { migration1, migration2, migration3, migration4 } from "../lib/schema";
import { sizes } from "../lib/model";
import { mkdirSync } from "node:fs";
export function setup(root: string) {
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(root + "/stride.db");
  if (
    !db.prepare("SELECT name FROM sqlite_master WHERE name='products'").get()
  ) {
    db.exec(migration1 + migration2 + migration3 + migration4);
    seed.forEach(
      ([id, brand, name, price, original, category, color, desc], i) => {
        db.prepare(
          "INSERT INTO products(id,name,brand,price,original,category,color,description,image,fresh,published,model) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          id,
          name,
          brand,
          price,
          original,
          category,
          color,
          desc,
          "/" + id + ".webp",
          +(i < 5),
          1,
          ["studio", "chicago"].includes(id) ? "/" + id + ".glb" : null,
        );
        for (const size of sizes)
          db.prepare("INSERT INTO inventory VALUES(?,?,?)").run(
            id,
            size,
            (i + size) % 9,
          );
      },
    );
    db.prepare("INSERT INTO settings VALUES('campaigns',?)").run(
      JSON.stringify(campaigns),
    );
  }
  db.close();
}
