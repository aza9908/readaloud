// vosk-browser 0.0.8 embeds a classic Worker with old Emscripten bindings.
// Keep its acoustic decoder/WASM byte-for-byte intact, replacing only the
// three generated-JS factories with closures. The page forbids unsafe-eval.
import { createHash } from "node:crypto";

const workerHash = "7ba6b482f49ff3d49290b85f4ca13d5c6a5787b237cac1c6d15129668d36f529";

function staticBindings(worker) {
  if (createHash("sha256").update(worker).digest("hex") !== workerHash)
    throw Error("Unexpected Vosk worker. Review CSP compatibility before upgrading vosk-browser.");
  function replace(start, end, source) {
    const from = worker.indexOf(start), until = worker.indexOf(end, from);
    if (from < 0 || until < 0) throw Error("Unknown Vosk binding " + start);
    worker = worker.slice(0, from) + source + worker.slice(until);
  }
  replace("function createNamedFunction(", "var emval_free_list=", `
    function createNamedFunction(name, body) {
      function wrapper() { return body.apply(this, arguments); }
      return Object.defineProperty(wrapper, "name", {value: makeLegalFunctionName(name), configurable:true});
    }
  `);
  replace("function craftInvokerFunction(", "function heap32VectorToArray(", `
    function craftInvokerFunction(name, types, klass, invoke, target) {
      if (types.length < 2) throwBindingError("Missing return or instance type");
      const method = types[1] !== null && klass !== null;
      const params = types.slice(method ? 1 : 2);
      const needsStack = params.some(type => type.destructorFunction === undefined);
      return createNamedFunction(name, function(...args) {
        if (args.length !== types.length - 2) throwBindingError("Wrong number of arguments for " + name);
        if (method) args.unshift(this);
        const stack = needsStack ? [] : null;
        const wired = params.map((type,i) => type.toWireType(stack, args[i]));
        const value = invoke(target, ...wired);
        if (stack) runDestructors(stack);
        else params.forEach((type,i) => type.destructorFunction?.(wired[i]));
        if (types[0].name !== "void") return types[0].fromWireType(value);
      });
    }
  `);
  replace("function __emval_get_method_caller(", "function __emval_incref(", `
    function __emval_get_method_caller(count, ptr) {
      const [result, ...params] = __emval_lookupTypes(count, ptr);
      return __emval_addMethodCaller(function(handle, name, destructors, address) {
        const args = params.map(type => {
          const arg = type.readValueFromPointer(address);
          address += type.argPackAdvance;
          return arg;
        });
        const value = handle[name](...args);
        params.forEach((type,i) => type.deleteObject?.(args[i]));
        if (!result.isVoid) return result.toWireType(destructors, value);
      });
    }
  `);
  // The hint channel is strictly cache-only. Even if storage is evicted
  // between the IDB check and worker startup it must not fetch a language.
  replace('const storagePath = "/vosk";', 'const modelPath =', `
    const bundled = modelUrl.startsWith("bookser-bundle:");
    if (bundled) {
      modelUrl = modelUrl.slice("bookser-bundle:".length);
      if (!modelUrl.startsWith("blob:")) throw Error("Expected an in-memory app asset");
    }
    const cacheOnly = modelUrl.startsWith("bookser-cache:");
    if (cacheOnly) modelUrl = modelUrl.slice("bookser-cache:".length);
    const storagePath = "/vosk";
  `);
  // Native assets are already installed. Avoid hydrating unrelated web
  // models from IndexedDB, or persisting another copy of the archive.
  replace('this.Vosk.FS.mount(this.Vosk.IDBFS', 'return this.Vosk.syncFilesystem(true);', `
    if (bundled) return;
    this.Vosk.FS.mount(this.Vosk.IDBFS, {}, storagePath);
  `);
  replace('// TODO parse Url', 'const fullModelUrl =', `
    if (bundled) return this.Vosk.downloadAndExtract(modelUrl, modelPath);
    if (cacheOnly) {
      const fs = this.Vosk.FS;
      if (!fs.isFile(fs.stat(modelPath + "/extracted.ok").mode)) throw Error("Model not installed");
      return;
    }
  `);
  replace('return this.Vosk.syncFilesystem(false);', '})', 'if (!bundled && !cacheOnly) return this.Vosk.syncFilesystem(false);');
  return worker;
}

export function voskCsp() {
  return {
    name: "bookser-vosk-csp",
    enforce: "pre",
    transform(code, id) {
      if (!id.replaceAll("\\","/").endsWith("/vosk-browser/dist/vosk.js")) return;
      const marker = "var WorkerFactory = createBase64WorkerFactory('";
      const index = code.indexOf(marker);
      const start = index + marker.length, end = code.indexOf("'", start);
      if (index < 0 || end <= start) throw Error("Missing embedded Vosk worker");
      const raw = Buffer.from(code.slice(start, end), "base64").toString("utf8");
      return { code: code.slice(0, start) + Buffer.from(staticBindings(raw)).toString("base64") + code.slice(end), map: null };
    },
  };
}
