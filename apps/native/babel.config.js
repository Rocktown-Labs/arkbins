// oxlint-disable unicorn/prefer-module -- Babel loads this config with require(), so it stays CommonJS.
const varlockPlugin = require("@varlock/expo-integration/babel-plugin");
const hermesAsyncArrowRestParams = require("./babel-plugins/hermes-async-arrow-rest-params");

module.exports = {
  presets: ["babel-preset-expo"],
  plugins: [varlockPlugin, hermesAsyncArrowRestParams],
};
