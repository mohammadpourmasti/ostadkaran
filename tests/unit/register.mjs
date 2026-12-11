// Lets `node --test` run the repo's TypeScript helpers directly: Node strips the types, this hook resolves the
// "@/..." path alias and extension-less relative imports to .ts files. Only pure modules (no Next imports) are tested.
import { register } from "node:module";

register("./alias-hooks.mjs", import.meta.url);
