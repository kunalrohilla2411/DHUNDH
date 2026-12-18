import tailwind from "@tailwindcss/vite";
export default {
  optimizeDeps: { exclude: ["maplibre-gl"] },
  plugins: [tailwind()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
};
