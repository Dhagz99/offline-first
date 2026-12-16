import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
    resolve: {
        alias: {
            "@": fileURLToPath(
                new URL("./src", import.meta.url)
            ),
        },
    },

    test: {
        environment: "node",

        include: [
            "src/**/*.integration.test.ts",
        ],

        setupFiles: [
            "./src/tests/integration/integration.setup.ts",
        ],

        fileParallelism: false,

        testTimeout: 60_000,

        hookTimeout: 60_000,

        retry: 0,
    },
});