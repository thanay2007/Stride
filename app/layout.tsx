import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/manrope";
import "./style.css";
import "./account.css";
export const metadata = {
  title: "STRIDE — Every Step. Every Story.",
  description:
    "Explore sneakers, running shoes and custom designs in the STRIDE demo store.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
import "./retail.css";
import "./refresh.css";
import "./admin.css";
import "./cart.css";
