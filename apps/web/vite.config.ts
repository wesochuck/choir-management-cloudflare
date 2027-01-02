import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

interface BundleChunkLike {
  readonly fileName: string;
  readonly imports?: readonly string[];
  readonly isEntry?: boolean;
  readonly type: string;
  readonly viteMetadata?: {
    readonly importedAssets?: ReadonlySet<string>;
    readonly importedCss?: ReadonlySet<string>;
  };
}

function addChunkMetadataAssets(chunk: BundleChunkLike, assets: Set<string>): void {
  const metadata = chunk.viteMetadata;
  if (!metadata) return;
  for (const file of [...(metadata.importedCss ?? []), ...(metadata.importedAssets ?? [])]) {
    if (!file.endsWith(".map")) assets.add(`/${file}`);
  }
}

function collectSeedChunkNames(bundle: Readonly<Record<string, BundleChunkLike>>): string[] {
  const corePrefixes = ["assets/App-", "assets/PlayerApp-", "assets/PublicPlayerView-"];
  return Object.values(bundle)
    .filter(
      (item) =>
        item.type === "chunk" &&
        (item.isEntry === true || corePrefixes.some((prefix) => item.fileName.startsWith(prefix))),
    )
    .map((item) => item.fileName);
}

function collectBundleDependencyClosure(
  bundle: Readonly<Record<string, BundleChunkLike>>,
): Set<string> {
  // Walk static imports + CSS + static assets for index entry and offline Practice Player
  // chunks so offline reloads never miss a shared chunk, while unrelated admin feature
  // bundles stay out of the Service Worker precache.
  const queue = collectSeedChunkNames(bundle);
  const visited = new Set<string>();
  const assets = new Set<string>();
  while (queue.length > 0) {
    const fileName = queue.pop();
    if (!fileName || visited.has(fileName)) continue;
    visited.add(fileName);
    if (!fileName.endsWith(".map")) assets.add(`/${fileName}`);
    const chunk = bundle[fileName];
    if (chunk?.type !== "chunk") continue;
    addChunkMetadataAssets(chunk, assets);
    for (const imported of chunk.imports ?? []) {
      if (!visited.has(imported)) queue.push(imported);
    }
  }
  return assets;
}

async function collectPrecacheAssets(
  resolvedOutDir: string,
  bundleClosure: ReadonlySet<string>,
): Promise<string[]> {
  const indexHtml = await fs.readFile(path.join(resolvedOutDir, "index.html"), "utf-8");
  const entryAssets = new Set<string>(["/", "/index.html", ...bundleClosure]);
  for (const match of indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    const assetUrl = match[1];
    if (assetUrl && !assetUrl.endsWith(".map")) {
      entryAssets.add(assetUrl);
    }
  }
  try {
    const rootFiles = await fs.readdir(resolvedOutDir);
    const iconExtensions = [".ico", ".svg", ".png"];
    for (const file of rootFiles) {
      if (!file.startsWith(".") && iconExtensions.some((ext) => file.endsWith(ext))) {
        entryAssets.add(`/${file}`);
      }
    }
  } catch {
    // Assets directory is primary
  }
  return Array.from(entryAssets).sort();
}

function serviceWorkerPrecachePlugin(): Plugin {
  let resolvedOutDir = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "dist");
  let resolvedPublicDir = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "public");
  let bundleClosure = new Set<string>();

  return {
    name: "service-worker-precache",
    apply: "build",
    configResolved(config) {
      resolvedOutDir = path.resolve(config.root, config.build.outDir);
      resolvedPublicDir = path.resolve(config.root, config.publicDir || "public");
    },
    generateBundle(_options, bundle) {
      bundleClosure = collectBundleDependencyClosure(bundle);
    },
    async closeBundle() {
      const assetsDir = path.join(resolvedOutDir, "assets");
      const swPath = path.join(resolvedOutDir, "sw.js");
      const swSourcePath = path.join(resolvedPublicDir, "sw.js");

      const assetFiles = (await fs.readdir(assetsDir)).filter(
        (file) => !file.endsWith(".map") && file !== "sw.js",
      );
      const precacheAssets = await collectPrecacheAssets(resolvedOutDir, bundleClosure);

      // Hash over ALL built assets and contents of unhashed precached files so every deploy rotates the SW cache cleanly.
      const unhashedDigests = await Promise.all(
        precacheAssets
          .filter((asset) => !asset.startsWith("/assets/"))
          .map(async (asset) => {
            const rel = asset === "/" ? "index.html" : asset.replace(/^\/+/, "");
            try {
              const bytes = await fs.readFile(path.join(resolvedOutDir, rel));
              const digest = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
              return `${asset}:${digest}`;
            } catch {
              return asset;
            }
          }),
      );
      const hashInput = [
        ...precacheAssets,
        ...unhashedDigests,
        ...assetFiles.map((file) => `/assets/${file}`),
      ]
        .sort()
        .join(";");
      const buildHash = crypto.createHash("sha256").update(hashInput).digest("hex").slice(0, 10);
      const cacheName = `choir-shell-${buildHash}`;

      let swContent = await fs.readFile(swSourcePath, "utf-8");

      if (!swContent.includes('/* __SHELL_CACHE_NAME__ */ "choir-shell-v1"')) {
        throw new Error(
          "Failed to find SHELL_CACHE_NAME placeholder in apps/web/public/sw.js. Ensure '/* __SHELL_CACHE_NAME__ */ \"choir-shell-v1\"' is present.",
        );
      }
      if (!swContent.includes("/* __PRECACHE_MANIFEST__ */ []")) {
        throw new Error(
          "Failed to find PRECACHE_MANIFEST placeholder in apps/web/public/sw.js. Ensure '/* __PRECACHE_MANIFEST__ */ []' is present.",
        );
      }

      swContent = swContent
        .replace('/* __SHELL_CACHE_NAME__ */ "choir-shell-v1"', JSON.stringify(cacheName))
        .replace("/* __PRECACHE_MANIFEST__ */ []", JSON.stringify(precacheAssets));

      await fs.writeFile(swPath, swContent, "utf-8");
    },
  };
}

const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:8787";
// Preserve the browser's Host header (e.g. fullstack.localhost:5173) so the local
// Worker resolves tenant hostnames and CSRF origin checks match the Vite origin.
const apiProxyOptions = {
  changeOrigin: false,
  target: apiProxyTarget,
};

export default defineConfig({
  build: {
    sourcemap: true,
    target: "es2022",
  },
  plugins: [tailwindcss(), react(), serviceWorkerPrecachePlugin()],
  server: {
    proxy: {
      "/api": apiProxyOptions,
    },
  },
  preview: {
    proxy: {
      "/api": apiProxyOptions,
    },
  },
});
