import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "API_");
  return {
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: process.env.API_PROXY_TARGET || env.API_PROXY_TARGET || "http://localhost:5001",
          changeOrigin: true,
        },
      },
    },
    preview: { port: 4173 },
  };
});
