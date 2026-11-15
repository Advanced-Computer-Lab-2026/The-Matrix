import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "API_");
  const proxy = {
    "/api": {
      target: process.env.API_PROXY_TARGET || env.API_PROXY_TARGET || "http://localhost:5001",
      changeOrigin: true,
    },
  };
  return {
    server: {
      port: 5173,
      proxy,
    },
    preview: { port: 4173, proxy },
  };
});
