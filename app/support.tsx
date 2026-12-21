import { useShop, form } from "./context";
import { money, statuses, type Order, type Address } from "@/lib/model";
import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  MapPin,
  Package,
  Pencil,
  UserRound,
  LockKeyhole,
} from "lucide-react";
export function Orders({
  list,
  admin = false,
}: {
  list: Order[];
  admin?: boolean;
}) {
  const { act, path, busy } = useShop();
  const [cancel, setCancel] = useState("");
  return (
    <>
      {!list.length && <p>No orders yet.</p>}
      {list.map((o) => {
        const next = statuses[statuses.indexOf(o.status) + 1];
        const update = (status: string) =>
          act("admin-order", { id: o.id, status }, () => location.reload());
        return (
          <details key={o.id} open={list.length === 1}>
            <summary>
              #{o.id.slice(0, 8)} · {o.status} · {money(o.total)}
            </summary>
            <p>
              {o.created} UTC · Payment {o.payment.toLowerCase()}
            </p>
            <p>
              {o.email} · {o.address}
            </p>
            <p>
              {o.shipping
                ? "Express · " + money(o.shipping)
                : "Standard delivery"}
              {o.discount
                ? " · " + o.coupon + " saved " + money(o.discount)
                : ""}
              {o.tracking ? " · Tracking " + o.tracking : ""}
            </p>
            {o.billing && <p>Billing address · {o.billing}</p>}
            {o.status === "Pending" && !admin && (
              <a href={"/checkout/payment?id=" + o.id} className="more">
                Continue payment
              </a>
            )}
            {o.items.map((l, i) => (
              <div className="line" key={i}>
                <img src={l.image} alt="" />
                <div>
                  {l.name} · UK {l.size} × {l.qty}
                  <p>{money(l.price * l.qty)}</p>
                  {l.design && (
                    <>
                      <code>
                        {l.design.text} {l.design.symbol} {l.design.sticker} ·{" "}
                        {l.design.tint} / {l.design.ink}
                      </code>
                      {admin && (
                        <a
                          className="more"
                          download={o.id + "-" + i + ".json"}
                          href={
                            "data:application/json;charset=utf-8," +
                            encodeURIComponent(
                              JSON.stringify(
                                {
                                  ...l.design,
                                  region:
                                    l.design.region ||
                                    (l.design.version === "photo-v1"
                                      ? "photo placement (x, y)"
                                      : "outer-heel"),
                                  size: l.size,
                                  quantity: l.qty,
                                },
                                null,
                                2,
                              ),
                            )
                          }
                        >
                          Download print details
                        </a>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
            {!admin && (
              <div className="actions">
                {!path.endsWith(o.id) && (
                  <a className="more" href={"/account/orders/" + o.id}>
                    Order details <ArrowUpRight size={16} />
                  </a>
                )}
                {o.status === "Confirmed" &&
                  o.payment === "Unpaid" &&
                  (cancel === o.id ? (
                    <>
                      <button
                        disabled={busy}
                        className="btn"
                        onClick={() =>
                          act("cancel-order", { id: o.id }, () =>
                            location.reload(),
                          )
                        }
                      >
                        Confirm cancellation
                      </button>
                      <button onClick={() => setCancel("")}>Keep order</button>
                    </>
                  ) : (
                    <button onClick={() => setCancel(o.id)}>
                      Cancel order
                    </button>
                  ))}
              </div>
            )}
            {admin && ["Packed", "Shipped", "Delivered"].includes(o.status) && (
              <form
                className="row"
                onSubmit={(e) =>
                  act("admin-tracking", { id: o.id, ...form(e) }, () =>
                    location.reload(),
                  )
                }
              >
                <input
                  name="tracking"
                  defaultValue={o.tracking || ""}
                  aria-label="Tracking number"
                  required
                  maxLength={100}
                />
                <button className="more">Save tracking</button>
              </form>
            )}
            {admin && statuses.includes(o.status) && (
              <div className="actions">
                {next && (
                  <button className="btn" onClick={() => update(next)}>
                    Mark {next.toLowerCase()}
                  </button>
                )}
                {o.status === "Confirmed" && o.payment === "Unpaid" && (
                  <button onClick={() => update("Cancelled")}>
                    Cancel order
                  </button>
                )}
              </div>
            )}
          </details>
        );
      })}
    </>
  );
}
function Recovery() {
  const { path, act, busy } = useShop();
  const [sent, set] = useState(false);
  const reset = path === "/reset-password";
  return (
    <main className="wrap narrow">
      <h1>{reset ? "Choose a password" : "Reset password"}</h1>
      {sent ? (
        <>
          <p role="status">
            {reset
              ? "Your password has changed. Sign in again."
              : "If that account exists, a link has been sent. It expires in 15 minutes."}
          </p>
          <a className="btn" href="/login">
            Sign in
          </a>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            const fields = form(e);
            if (reset) fields.code = location.hash.slice(1);
            act(path.slice(1), fields, () => {
              set(true);
              if (reset) history.replaceState(null, "", path);
            });
          }}
        >
          {reset ? (
            <label>
              New password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
              />
            </label>
          ) : (
            <label>
              Account email
              <input required type="email" name="email" autoComplete="email" />
            </label>
          )}
          <button disabled={busy} className="btn">
            {reset ? "Change password" : "Send reset link"}
          </button>
        </form>
      )}
    </main>
  );
}
export function DeliveryFields({
  address,
  checkout = false,
}: {
  address?: Address;
  checkout?: boolean;
}) {
  const { user } = useShop();
  return (
    <>
      <label>
        Full name
        <input
          required
          name="name"
          autoComplete="name"
          maxLength={100}
          defaultValue={address?.name || user?.name}
        />
      </label>
      {checkout && (
        <label>
          Email
          <input
            required
            type="email"
            name="email"
            autoComplete="email"
            defaultValue={user?.email}
          />
        </label>
      )}
      <label>
        Phone (10 digits)
        <input
          required
          type="tel"
          name="phone"
          autoComplete="tel-national"
          pattern="[0-9]{10}"
          defaultValue={address?.phone}
        />
      </label>
      <label>
        Street address
        <input
          required
          name="address"
          autoComplete="street-address"
          maxLength={300}
          defaultValue={address?.address}
        />
      </label>
      <div className="deliveryRow">
        <label>
          City
          <input
            required
            name="city"
            autoComplete="address-level2"
            maxLength={100}
            defaultValue={address?.city}
          />
        </label>
        <label>
          PIN code (6 digits)
          <input
            required
            name="pin"
            autoComplete="postal-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            defaultValue={address?.pin}
          />
        </label>
      </div>
    </>
  );
}
function AddressBook() {
  const { addresses, busy, act } = useShop();
  const [id, edit] = useState(addresses.length ? "" : "new");
  return (
    <>
      <div className="row">
        <h3>Delivery addresses</h3>
        {!id && (
          <button className="more" onClick={() => edit("new")}>
            Add address
          </button>
        )}
      </div>
      {id ? (
        <form
          key={id}
          className="stack"
          onSubmit={(e) =>
            act(
              "address",
              { ...form(e), id: id === "new" ? undefined : id },
              () => location.reload(),
            )
          }
        >
          <DeliveryFields address={addresses.find((a) => a.id === id)} />
          <div className="actions">
            <button className="btn" disabled={busy}>
              Save address
            </button>
            <button type="button" onClick={() => edit("")}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        addresses.map((a) => (
          <div className="addressCard" key={a.id}>
            <b>{a.name}</b>
            <p>
              {a.address}, {a.city} {a.pin}
              <br />
              {a.phone}
            </p>
            <div className="actions">
              <button className="more" onClick={() => edit(a.id)}>
                Edit
              </button>
              <button
                onClick={() =>
                  act("delete-address", { id: a.id }, () => location.reload())
                }
              >
                Remove
              </button>
            </div>
          </div>
        ))
      )}
    </>
  );
}
export function Account() {
  const { user, path, act, orders, state, query, busy, notify } = useShop();
  if (["/forgot-password", "/reset-password"].includes(path))
    return <Recovery />;
  const register = path === "/register";
  if (path === "/login" && query.admin && !user?.admin)
    return (
      <main className="wrap narrow">
        <h1>Admin log in</h1>
        <form
          className="stack"
          onSubmit={(e) =>
            act("login", form(e), () => (location.href = "/admin"))
          }
        >
          <label>
            Username
            <input required name="email" autoComplete="username" />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              name="password"
              maxLength={128}
              autoComplete="current-password"
            />
          </label>
          <button disabled={busy} className="btn">
            Log in
          </button>
        </form>
      </main>
    );
  if (
    !user &&
    !path.startsWith("/account/orders") &&
    path !== "/account/customizations"
  )
    return (
      <main className="wrap narrow">
        <h1>{register ? "Join STRIDE" : "Sign in"}</h1>
        <form
          className="stack"
          onSubmit={(e) =>
            act(
              register ? "register" : "login",
              form(e),
              () => (location.href = "/account"),
            )
          }
        >
          {register && (
            <label>
              Name
              <input required name="name" autoComplete="name" />
            </label>
          )}
          <label>
            Email
            <input
              required
              type={register ? "email" : "text"}
              name="email"
              autoComplete={register ? "email" : "username"}
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              name="password"
              minLength={register ? 8 : 1}
              maxLength={128}
              placeholder="At least 8 characters"
              autoComplete={register ? "new-password" : "current-password"}
            />
          </label>
          <button disabled={busy} className="btn">
            {register ? "Create account" : "Sign in"}
          </button>
          <a className="more" href={register ? "/login" : "/register"}>
            {register ? "Already registered? Sign in" : "Create an account"}
          </a>
          {!register && <a href="/forgot-password">Forgot password?</a>}
          <a href="/account/orders">Guest orders and designs</a>
        </form>
      </main>
    );
  const tab = path.split("/")[2] || "orders";
  return (
    <main className="wrap">
      <h1>{user?.name || "Guest"}</h1>
      <div className="accountBody">
        <aside>
          {user && <p>{user.email}</p>}
          {(
            [
              ["orders", "Orders", Package],
              ["customizations", "Saved designs", Pencil],
              ["addresses", "Addresses", MapPin],
              ["profile", "Profile", UserRound],
              ["settings", "Security", LockKeyhole],
            ] as const
          ).map(
            ([key, title, Icon]) =>
              (user || key === "orders" || key === "customizations") && (
                <a
                  key={key}
                  href={"/account/" + key}
                  aria-current={tab === key ? "page" : undefined}
                >
                  <Icon size={19} />
                  {title}
                </a>
              ),
          )}
          <div className="actions">
            {user && (
              <button
                className="more"
                onClick={() => act("logout", {}, () => (location.href = "/"))}
              >
                Sign out
              </button>
            )}
            {!!user?.admin && (
              <a className="btn" href="/admin">
                Manage store
              </a>
            )}
          </div>
        </aside>
        <section>
          {tab === "orders" && (
            <>
              <h3>{path.split("/")[3] ? "Order details" : "Your orders"}</h3>
              <Orders list={orders} />
              {!orders.length && (
                <a className="btn" href="/shop">
                  Shop footwear
                </a>
              )}
            </>
          )}
          {tab === "profile" && (
            <form
              className="stack"
              onSubmit={(e) => act("profile", form(e), () => location.reload())}
            >
              <h3>Profile</h3>
              <label>
                Display name
                <input
                  name="name"
                  required
                  maxLength={100}
                  defaultValue={user?.name}
                />
              </label>
              <button disabled={busy} className="btn">
                Save profile
                <Check size={16} />
              </button>
            </form>
          )}
          {tab === "settings" && (
            <>
              <h3>Account security</h3>
              <a className="more" href="/forgot-password">
                Reset password
              </a>
              <button
                className="btn"
                onClick={() =>
                  act("signout-others", {}, () =>
                    notify("Signed out on other devices."),
                  )
                }
              >
                Sign out on other devices
              </button>
            </>
          )}
          {tab === "addresses" && <AddressBook />}
          {tab === "customizations" && (
            <>
              <h3>Saved designs</h3>
              {state.saved.map((d, i) => (
                <a
                  className="category"
                  key={i}
                  href={
                    "/products/" +
                    encodeURIComponent(d.product || "studio") +
                    "?customize=1&design=" +
                    i
                  }
                >
                  {d.text || "Studio design"} {d.symbol} {d.sticker} · Edit
                </a>
              ))}
              <a className="more" href="/shop">
                Pick a pair to customise
              </a>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
const copy: Record<string, string[]> = {
  about: [
    "Every Step. Every Story.",
    "STRIDE brings court classics, track shoes and everyday pairs into one shop. Explore the shape, see the colours, then add lettering and stickers to eligible designs.",
    "This is an independent portfolio store. The catalogue includes StockX product information via Packet. Store prices and stock are managed separately.",
  ],
  shipping: [
    "Shipping",
    "Demo orders use Indian addresses and include free standard shipping. No products are dispatched. Track test orders from your account or the guest orders page on this device.",
  ],
  returns: [
    "Returns",
    "Open your orders and select Cancel order before processing begins. For other requests, contact us with your order number. No physical merchandise is shipped.",
  ],
  privacy: [
    "Privacy",
    "The store uses a session cookie for your sign-in, wishlist, bag and designs. Email addresses, order details, subscriptions and support requests are stored in the store database. Use fictional delivery details when testing. Contact us for removal requests.",
  ],
  terms: [
    "Terms",
    "This demo does not sell or ship real products. Brands belong to their respective owners. Single-photo 3D previews estimate unseen surfaces. Personalisation is a digital preview.",
  ],
  faq: [
    "FAQ",
    "Which size should I choose? All pairs are listed in UK sizes. Check the guide beside the size selector.",
    "How do I save a design? Open any pair, choose Customise, edit it and select Save design. Find it under your account.",
    "Will I be charged? No. Checkout creates demo orders only.",
  ],
  contact: [
    "Contact",
    "Include your order number for questions about a purchase. Please leave out payment details.",
  ],
};
export function Info() {
  const { path, act, notify } = useShop();
  const [title, ...paragraphs] = copy[path.split("/")[1]];
  return (
    <main className="wrap narrow">
      <h1>{title}</h1>
      {paragraphs.map((p) => (
        <p key={p}>{p}</p>
      ))}
      {path === "/contact" ? (
        <form
          className="stack"
          onSubmit={(e) => {
            const el = e.currentTarget;
            act("contact", form(e), () => {
              el.reset();
              notify("Message received.");
            });
          }}
        >
          <label>
            Email
            <input type="email" name="email" required />
          </label>
          <label>
            Message
            <textarea name="body" minLength={3} maxLength={2000} required />
          </label>
          <button className="btn">Send message</button>
        </form>
      ) : (
        <a className="more" href="/contact">
          Contact us
        </a>
      )}
    </main>
  );
}
