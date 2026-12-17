// Drizzle's migrations import .sql files; expo-sqlite's web driver ships a wasm asset.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.resolver.sourceExts.push("sql");
config.resolver.assetExts.push("wasm");

/**
 * The environments `@expo/metro-config` renders to a string rather than to a
 * screen: "node" for the static HTML pass, "react-server" for RSC.
 */
const SERVER_ENVIRONMENTS = new Set(["node", "react-server"]);

const SERVER_SQLITE_STUB = path.resolve(__dirname, "src/kit/db/expo-sqlite.server.js");

/**
 * Supabase's Realtime transport, as supabase-js imports it: it builds one
 * whether or not anything subscribes, and Metro does not tree-shake. Live
 * channels (`src/kit/sync/live.ts`) import the real one lazily, into a chunk
 * the entry does not carry.
 */
const REALTIME_STUB = path.resolve(__dirname, "src/kit/sync/realtime-absent.js");

/** `expo-sqlite` requires the devtools client behind `__DEV__`, which Metro collects before the minifier drops it: 14.8 KB of a release's entry. */
const DEVTOOLS_STUB = path.resolve(__dirname, "src/kit/db/devtools-absent.js");

/**
 * A server render has no database, so its bundle does not carry the driver.
 * `web.output` is "static": every route is rendered once in Node, and that pass
 * pulled expo-sqlite's Web Worker into a bundle that cannot chunk one. The stub
 * says what it answers with.
 */
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "expo-sqlite" && SERVER_ENVIRONMENTS.has(context.customResolverOptions?.environment)) {
    return { type: "sourceFile", filePath: SERVER_SQLITE_STUB };
  }
  if (moduleName === "@supabase/realtime-js" && context.originModulePath.includes(`${path.sep}@supabase${path.sep}supabase-js${path.sep}`)) {
    return { type: "sourceFile", filePath: REALTIME_STUB };
  }
  if (moduleName === "expo/devtools" && !context.dev) {
    return { type: "sourceFile", filePath: DEVTOOLS_STUB };
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

/**
 * Module ids counted per environment. Expo's one counter is shared by the server render and the client bundle,
 * which an export serialises in parallel: whichever came first took the short ids, so one tree's web entry
 * moved ~800 bytes between exports and the release budget measured a race.
 */
config.serializer.createModuleIdFactory = () => {
  const byEnvironment = new Map();
  return (modulePath, context) => {
    const environment = context?.environment ?? "client";
    if (!byEnvironment.has(environment)) byEnvironment.set(environment, new Map());
    const ids = byEnvironment.get(environment);
    if (!ids.has(modulePath)) ids.set(modulePath, ids.size);
    return ids.get(modulePath);
  };
};

module.exports = config;
