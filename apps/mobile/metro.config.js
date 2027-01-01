const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');
const projectOriginModulePath = path.join(projectRoot, 'package.json');

const SINGLETON_PACKAGES = [
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'react-native-reanimated',
  'react-native-worklets',
  'react-native-gesture-handler',
  'expo-router',
];

const REANCHORED_SINGLETON_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
]);

function resolveCanonicalPackageDir(pkgName) {
  try {
    const pkgJsonPath = require.resolve(`${pkgName}/package.json`, {
      paths: [projectRoot],
    });
    return fs.realpathSync(path.dirname(pkgJsonPath));
  } catch {
    return null;
  }
}

const singletonExtraNodeModules = {};
for (const pkgName of SINGLETON_PACKAGES) {
  const canonicalDir = resolveCanonicalPackageDir(pkgName);
  if (canonicalDir) {
    singletonExtraNodeModules[pkgName] = canonicalDir;
  }
}

const config = getDefaultConfig(projectRoot);

if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}
config.resolver.sourceExts = config.resolver.sourceExts.filter(
  (ext) => ext !== 'wasm'
);

config.server = config.server || {};
const prevEnhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const enhanced = prevEnhanceMiddleware
    ? prevEnhanceMiddleware(middleware, metroServer)
    : middleware;
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    return enhanced(req, res, next);
  };
};

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.unstable_enablePackageExports = true;
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  ...singletonExtraNodeModules,
};

const prevResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const baseResolve = prevResolveRequest ?? context.resolveRequest;

  if (
    REANCHORED_SINGLETON_MODULES.has(moduleName) ||
    moduleName.startsWith('react-dom/')
  ) {
    return baseResolve(
      {
        ...context,
        originModulePath: projectOriginModulePath,
      },
      moduleName,
      platform
    );
  }

  if (
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js') &&
    context.originModulePath
  ) {
    const originDir = path.dirname(context.originModulePath);
    const exactJsPath = path.resolve(originDir, moduleName);
    if (!fs.existsSync(exactJsPath)) {
      const stem = moduleName.slice(0, -3);
      if (fs.existsSync(path.resolve(originDir, `${stem}.ts`))) {
        return baseResolve(context, `${stem}.ts`, platform);
      }
      if (fs.existsSync(path.resolve(originDir, `${stem}.tsx`))) {
        return baseResolve(context, `${stem}.tsx`, platform);
      }
    }
  }
  return baseResolve(context, moduleName, platform);
};

module.exports = config;
