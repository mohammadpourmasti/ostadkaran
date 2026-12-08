import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);

function withTs(url) {
  if (/\.[cm]?[jt]sx?$/.test(url.pathname)) return url;
  const candidate = new URL(`${url.href}.ts`);
  return existsSync(fileURLToPath(candidate)) ? candidate : url;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) return nextResolve(withTs(new URL(specifier.slice(2), root)).href, context);
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.endsWith(".ts")) {
    return nextResolve(withTs(new URL(specifier, context.parentURL)).href, context);
  }
  return nextResolve(specifier, context);
}
