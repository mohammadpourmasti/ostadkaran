import { Head, Html, Main, NextScript } from "next/document";

// Only used by the files in pages/ (the 500 page); everything else is rendered by app/.
export default function Document() {
  return (
    <Html lang="fa" dir="rtl">
      <Head />
      <body style={{ margin: 0 }}>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
