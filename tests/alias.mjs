// Node no conoce el alias "@/" ni las rutas sin extensión que usa Next: aquí se resuelven.
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    const local = context.parentURL?.startsWith(root.href) && !context.parentURL.includes("/node_modules/");
    if (local && /^(@\/|\.\.?\/)/.test(name) && !/\.\w+$/.test(name)) {
      const url = name.startsWith("@/") ? new URL(name.slice(2), root) : new URL(name, context.parentURL);
      return next(`${url.href}.ts`, context);
    }
    return next(name, context);
  },
});
