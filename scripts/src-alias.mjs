// The modules of src/ import each other through the "@/" alias of tsconfig.json, which Node does
// not read. Node strips their types on its own; importing this file first tells it where "@/" is,
// so a script can then load a module of src/ with a dynamic import.
import { registerHooks } from "node:module";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(`${specifier.slice(2)}.ts`, SRC).href
      : specifier;
    return nextResolve(target, context);
  },
});
