import { defineConfig, globalIgnores } from "eslint/config";

import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,

    /* =========================
       TYPESCRIPT RULES
    ========================= */

    {
        files: ["**/*.ts", "**/*.tsx"],

        rules: {
            "@typescript-eslint/no-explicit-any": "error",

            "@typescript-eslint/no-unused-vars": [
                "error",
                {
                    argsIgnorePattern: "^_",
                    varsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                },
            ],

            "@typescript-eslint/no-require-imports": "error",

            "@typescript-eslint/ban-ts-comment": "error",

            "no-debugger": "error",

            "no-console": "off",
        },
    },

    /* =========================
       IGNORED DIRECTORIES
    ========================= */

    globalIgnores([
        "node_modules/**",

        ".next/**",
        ".next-central/**",
        ".next-branch-a/**",
        ".next-branch-b/**",

        "out/**",
        "build/**",
        "dist/**",
        "coverage/**",

        "next-env.d.ts",
    ]),
]);

export default eslintConfig;