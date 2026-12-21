import { defineConfig } from "vite";

export default defineConfig({
  base: "/klawe-melodie/",
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "three-core", test: /\/three\/build\/three\.core\.js$/ },
          ],
        },
      },
    },
  },
});
