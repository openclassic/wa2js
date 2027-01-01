import { defineConfig } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import { servePack, shell } from "./tools/byog/serve.ts";
import { copyFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { returnSites } from "./tools/return_sites.mjs";

export default defineConfig(() => ({
  // Runtime assets are addressed directly. Vite's public-file index and
  // chokidar would otherwise enumerate tens of thousands of voice clips.
  publicDir: false,
  base: process.env.WA2_PACK_BUILD === "1" ? "./" : "/",
  resolve: { alias: { "vitest-environment-vue-client": resolve("tests/ui/client.ts") } },
  test: { include: ["tests/**/*.test.ts"], environment: "node", silent: false },
  worker: { format: "es" },
  // Keep existing media, styles and unrelated legacy sources out of formatting.
  fmt: {
    printWidth: 110,
    ignorePatterns: [
      "public/**",
      "dist/**",
      "dist-pack/**",
      "work/**",
      "asset-pack/**",
      "docs/**",
      "*.md",
      "src/**/*.css",
      "src/engine/core/**",
      "tools/**",
      "index.html",
    ],
  },
  lint: {
    ignorePatterns: ["public/**", "dist/**", "dist-pack/**", "work/**", "asset-pack/**"],
    rules: {
      // Save snapshots deliberately omit transient fields via rest destructuring.
      "no-unused-vars": ["error", { ignoreRestSiblings: true }],
    },
    overrides: [
      {
        // Explicit control ranges are the script and save sanitizers' contract.
        files: ["src/engine/core/text.ts", "src/engine/persistence/saveSchema.ts", "tools/test_story.mjs"],
        rules: { "no-control-regex": "off" },
      },
      {
        // Assigning a canvas its own width resets the backing surface.
        files: [
          "tools/test_idle.mjs",
          "tools/test_partial_stage.mjs",
          "tools/test_slide_history.mjs",
          "tools/test_wipe_pixels.mjs",
        ],
        rules: { "no-self-assign": "off" },
      },
    ],
  },
  plugins: [
    {
      name: "wa2-media-css",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith(".css")) return;
        const file = "asset-pack/data/manifest.json";
        if (existsSync(file)) {
          const images = JSON.parse(readFileSync(file, "utf8")).media?.images;
          code = code.replace(/assets\/bgs\/[\w/]+\.png/g, (key) => images?.[key] ?? key);
        }
        if (process.env.WA2_PACK_BUILD !== "1") return code;
        // Hosts may relocate the shell from assets/ to Build/.
        return code.replace(/url\((["']?)\/(assets\/bgs|fonts)\//g, "url($1../$2/");
      },
    },
    vue({ template: { transformAssetUrls: false } }),
    {
      name: "wa2-static-assets",
      apply: "build",
      writeBundle({ dir }) {
        if (!dir) throw new Error("Missing build directory");
        mkdirSync(resolve(dir, "fonts"), { recursive: true });
        for (const file of shell) copyFileSync("public/" + file, resolve(dir, file));
      },
    },
    {
      name: "wa2-dev-assets",
      configureServer(server) {
        server.middlewares.use(servePack);
      },
      configurePreviewServer(server) {
        server.middlewares.use(servePack);
      },
    },
  ],
  optimizeDeps: { entries: ["index.html"] },
  define: {
    __RETURN_SITES__: JSON.stringify(
      existsSync("asset-pack/data/manifest.json") ? returnSites(resolve("asset-pack/data")) : {},
    ),
    __PACK_MODE__: JSON.stringify(process.env.WA2_PACK_BUILD === "1"),
    __EXTERNAL_SW__: JSON.stringify(process.env.WA2_EXTERNAL_SW === "1"),
  },
  build: {
    // Media is served independently from the app shell.
    copyPublicDir: false,
    rolldownOptions: {
      external: [/^(?:\.\.)?\/fonts\//, /^\.\.\/assets\/bgs\//, /^\/assets\/bgs\//, /^\.\/bgs\//],
    },
    chunkSizeWarningLimit: 4096,
  },
  server: {
    watch: { ignored: ["**/public/**", "**/work/**", "**/asset-pack/**", "**/dist-pack/**"] },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/work/**",
        "**/asset-pack/**",
        "**/dist-pack/**",
        "**/oracle/**",
        "**/public/**",
      ],
    },
  },
}));
