import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Offline loading (SPEC.md "Technology stack"): after a first visit, a
    // service worker serves every built file from the browser's cache, fonts
    // included, so the app opens and reloads with no internet. A new version
    // installs in the background and is used from the next reload or opening;
    // the registration script never reloads the page, so an update cannot
    // interrupt a round. Off in `vite dev`.
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script-defer",
      manifest: false,
      workbox: {
        // Every font subset, not only those the first visit used: an Arabic
        // round must work offline after an English first visit.
        globPatterns: ["**/*.{html,js,css,woff2,svg,png,ico}"],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        // A new version takes over as soon as it is installed (the open page
        // keeps the code it loaded), and the first visit's page is served by
        // the worker at once, without a reload.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
});
