import { defineConfig } from "vite";

export default defineConfig({
  server: { host: true, allowedHosts: true },
  preview: { host: true, allowedHosts: true },
  test: {
    include: ["../tests/unit/**/*.test.{js,mjs,ts}"],
  },
});
