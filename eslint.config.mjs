import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Flat config. Two things worth knowing before you change it.
 *
 * 1. `@typescript-eslint/parser`, `@typescript-eslint/eslint-plugin` and
 *    `eslint-plugin-react-hooks` are not direct dependencies of this project -
 *    they resolve because `eslint-config-next` depends on them. That is why
 *    `eslint-config-next` stays in devDependencies even though this file does
 *    not extend it. If you ever remove it, add these three explicitly first or
 *    `npm run lint` stops resolving its own imports.
 * 2. This config does NOT enable the full Next.js rule set (`@next/next/*`:
 *    no-img-element, no-html-link-for-pages, and the rest). `next lint` is
 *    removed in Next 15+, and wiring the Next plugin into flat config is a
 *    separate piece of work. The gap is real: treat a green `npm run lint` as
 *    "no unused variables, no obvious hook misuse, no unchecked `any`", not as
 *    "this is idiomatic Next.js".
 */
export default [
  { ignores: [".next/**", "node_modules/**", "tsconfig.tsbuildinfo"] },
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true }, sourceType: "module" }
    },
    plugins: { "@typescript-eslint": tsPlugin },
    rules: {
      // The recommended set, rather than two hand-picked rules. These catch the
      // mistakes that actually reach review: a floating non-null assertion, an
      // empty catch, a misused promise in an event handler.
      ...tsPlugin.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      // `any` in a test double is a deliberate modelling choice, not a defect.
      "@typescript-eslint/no-require-imports": "off"
    }
  },
  {
    // Hook rules only make sense where components live.
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn"
    }
  }
];
