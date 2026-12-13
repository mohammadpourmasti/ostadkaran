/* eslint-disable @next/next/no-html-link-for-pages -- a full page load is wanted after a server error */
import Head from "next/head";
import { siteConfig } from "@/lib/site";

// Shown when a page cannot be generated at all, e.g. a not-yet-cached error-code page while the database is down.
// Cached (ISR) routes do not reach app/error.tsx in that case, so without this file visitors would get the bare
// English "Internal Server Error". It is self-contained on purpose: it must not depend on the database, the app
// layout or the global stylesheet. Keep the wording in step with app/error.tsx.
const action = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  height: 48,
  padding: "0 24px",
  borderRadius: 16,
  border: "1.5px solid #0f4c81",
  color: "#0f4c81",
  fontWeight: 600,
  textDecoration: "none",
} as const;

export default function ServerError() {
  const { display, href } = siteConfig.contact.phone;
  return (
    <>
      <Head>
        <title>{`مشکلی پیش آمد | ${siteConfig.name}`}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
      </Head>
      <main
        style={{
          minHeight: "100vh",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
          textAlign: "center",
          background: "#f8fafc",
          color: "#0f172a",
          fontFamily: "Vazirmatn, Tahoma, sans-serif",
        }}
      >
        <h1 style={{ margin: 0, fontSize: 24, color: "#0f4c81" }}>مشکلی پیش آمد</h1>
        <p style={{ marginTop: 12, fontSize: 14, lineHeight: 2, color: "#475569" }}>
          لطفاً دوباره تلاش کنید. اگر مشکل ادامه داشت، تماس بگیرید.
        </p>
        <div style={{ marginTop: 16, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 12 }}>
          {/* An empty address reloads the current page, also without JavaScript. */}
          <a href="" style={action}>
            تلاش دوباره
          </a>
          <a href={href} style={{ ...action, background: "#f59e0b", borderColor: "#f59e0b", color: "#0f172a" }}>
            تماس: <span dir="ltr">{display}</span>
          </a>
        </div>
        <a href="/" style={{ marginTop: 24, color: "#0f4c81", fontSize: 14 }}>
          صفحه اصلی
        </a>
      </main>
    </>
  );
}
