const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

const mobileModules = path.resolve(projectRoot, "node_modules");
const rootModules = path.resolve(workspaceRoot, "node_modules");

const webBlock = new RegExp(
  `${path.resolve(workspaceRoot, "apps/web").replace(/[/\\]/g, "[/\\\\]")}[/\\\\].*`,
);
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = existingBlockList
  ? [existingBlockList, webBlock].flat()
  : webBlock;

function resolveModuleDir(name) {
  for (const base of [mobileModules, rootModules]) {
    const candidate = path.join(base, name);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return candidate;
    }
  }
  throw new Error(`Unable to resolve module "${name}"`);
}

config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  react: resolveModuleDir("react"),
  "react-native": resolveModuleDir("react-native"),
  "react-native-safe-area-context": resolveModuleDir("react-native-safe-area-context"),
  "react-native-screens": resolveModuleDir("react-native-screens"),
  "react-native-gesture-handler": resolveModuleDir("react-native-gesture-handler"),
  expo: resolveModuleDir("expo"),
};

module.exports = config;
