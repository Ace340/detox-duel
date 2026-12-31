const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Use absolute paths to avoid any CWD-relative resolution issues
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

// The local native modules live in ./modules, which is inside the project root,
// so Metro already watches them. Do NOT add workspaceRoot here: that causes
// Metro to resolve the entry file from the workspace root instead of the
// project root, breaking the Gradle JS bundle step.
config.watchFolders = [];

// Force Metro to resolve all packages from the app's node_modules first,
// then fall back to the workspace root's node_modules for hoisted deps.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// Ensure the project root is set explicitly as absolute path
config.projectRoot = projectRoot;

module.exports = config;
