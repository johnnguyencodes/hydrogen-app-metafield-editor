// ESLint flat config: TypeScript on Node. (The uploader page is plain HTML with an
// inline script, which ESLint does not read.)
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "media/", "content/", "scratch/", "node_modules/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Untyped Admin API fakes and the one-off cleanup script. Listed in the
    // cleanup PR for John: type these properly, then delete this block.
    files: [
      "scripts/cleanup/runOldFields.ts",
      "scripts/cleanup/runOldFields.test.ts",
      "src/sync/testShop.ts",
    ],
    rules: { "@typescript-eslint/no-explicit-any": "warn" },
  },
  prettier,
);
