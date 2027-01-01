import { defineConfig } from "oxlint";

const DB_MESSAGE =
  'Go through @openstatus/services. Database access outside it is a defect; see AGENTS.md "Architecture".';

// An override replaces this rule instead of merging, so one that adds a
// restriction spreads these in.
const BASE_PATHS = [
  { name: "@openstatus/db", allowTypeImports: true, message: DB_MESSAGE },
  { name: "drizzle-orm", allowTypeImports: true, message: DB_MESSAGE },
  {
    name: "@openpanel/nextjs",
    importNames: ["useOpenPanel"],
    message:
      "Analytics are server-side: tRPC `.meta({ track: Events.X })`, or setupAnalytics in a route. No client tracking.",
  },
];
const BASE_IMPORTS = {
  paths: BASE_PATHS,
  patterns: [
    {
      group: [
        "@openstatus/db/**",
        "!@openstatus/db/src/schema",
        "!@openstatus/db/src/schema/**",
        // Environment validation only; no client.
        "!@openstatus/db/env.mjs",
        "drizzle-orm/**",
      ],
      allowTypeImports: true,
      message: DB_MESSAGE,
    },
    {
      group: [
        "framer-motion",
        "motion",
        "motion/*",
        "gsap",
        "gsap/*",
        "react-spring",
        "@react-spring/*",
      ],
      message:
        'CSS transitions only; there is no animation library in this repo. See docs/DESIGN.md "Motion".',
    },
    {
      group: [
        "pagefind",
        "@pagefind/*",
        "@orama/*",
        "algoliasearch",
        "algoliasearch/*",
        "@algolia/*",
      ],
      message:
        "Search is homegrown: the ranker is in apps/web/src/app/api/search, the index in apps/web/src/content/utils/search-index.ts.",
    },
  ],
};
// Columns live in `data-table/<name>/columns.tsx`, never inline in a
// component or a page.
const COLUMN_DEF_PATH = {
  name: "@tanstack/react-table",
  importNames: ["ColumnDef"],
  message:
    "Define table columns in `components/data-table/<name>/columns.tsx`, not inline.",
};
const LUCIDE_PATTERN = {
  group: ["lucide-react", "lucide-react/**"],
  message:
    "Import from `@openstatus/icons`, which the ICON_SET build switches to Nucleo. Add a missing icon to both sets there.",
};
// Viewer ids and dashboard user ids share a numeric space, so the status
// page serves `statusPageAppRouter` and nothing else.
const APP_ROUTER_PATHS = ["@openstatus/api", "@openstatus/api/src/root"].map(
  (name) => ({
    name,
    importNames: ["appRouter"],
    message:
      "The status page mounts `statusPageAppRouter` (@openstatus/api/src/status-page) only; `appRouter` would expose the dashboard procedures to visitors.",
  }),
);

export default defineConfig({
  plugins: ["eslint", "typescript", "react", "unicorn", "oxc"],
  jsPlugins: ["./tooling/oxlint/plugin.js"],
  categories: {
    correctness: "warn",
  },
  rules: {
    // Kept off for parity with the previous Biome config.
    "react/no-array-index-key": "off", // biome suspicious/noArrayIndexKey
    "no-case-declarations": "off", // biome correctness/noSwitchDeclarations
    // No oxlint equivalent, so dropped: biome performance/noAccumulatingSpread,
    // complexity/noForEach, a11y/noSvgWithoutTitle, a11y/useAltText,
    // a11y/useKeyWithClickEvents. Their suppressions are removed.

    // Mirror Biome's recommended set. Existing violations are suppressed in-code.
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrors: "none",
        ignoreRestSiblings: true,
      },
    ],
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-assertion": "error",
    "react/no-danger": "error",
    "react/exhaustive-deps": "error",
    "no-unsafe-optional-chaining": "error",
    "no-control-regex": "error",
    "no-constant-binary-expression": "error",
    "unicorn/no-new-array": "error",
    "unicorn/prefer-node-protocol": "error",
    // Database access goes through @openstatus/services; the override below
    // lists the places allowed to reach the client directly. Type imports
    // and schema sub-paths (zod schemas, enum constants) stay importable.
    "no-restricted-imports": ["error", BASE_IMPORTS],
  },
  ignorePatterns: [
    // Deliberately bad code, linted by tooling/oxlint/check-fixtures.mts.
    "tooling/oxlint/fixtures/**",
    "packages/ui/src/components/*.ts",
    "packages/ui/src/components/*.tsx",
    // Vendored from the data-table-filters shadcn registry — reformatting or
    // hand-patching these makes the next `shadcn add` a merge conflict.
    "packages/ui/src/components/data-table-filters/**",
    "packages/ui/src/lib/data-table-filters/**",
    "apps/dashboard/src/lib/react-table.d.ts",
    "packages/ui/src/react-table.d.ts",
    "apps/dashboard/src/scripts/*.ts",
    "packages/proto/gen/**",
    "**/*_pb.ts",
    "**/drizzle/meta/**",
    "**/.content-collections/**",
    ".devbox/**",
    "**/*.astro",
  ],
  overrides: [
    {
      // Published through the shadcn registry: every import becomes an
      // install for consumers, most of whom are not on Next.js.
      files: ["packages/ui/src/components/blocks/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            ...BASE_IMPORTS,
            patterns: [
              ...BASE_IMPORTS.patterns,
              {
                group: [
                  "next",
                  "next/*",
                  "next-intl",
                  "next-intl/*",
                  "next-themes",
                  "@trpc/*",
                  "@/**",
                ],
                message:
                  "Blocks import nothing app-specific. Take routing, i18n and theming through slot props and StatusBlocksI18nProvider; see packages/ui/AGENTS.md.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["apps/*/src/**/*.ts", "apps/*/src/**/*.tsx"],
      excludeFiles: ["**/data-table/**", "apps/status-page/src/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          { ...BASE_IMPORTS, paths: [...BASE_PATHS, COLUMN_DEF_PATH] },
        ],
      },
    },
    {
      files: ["apps/dashboard/src/**/*.ts", "apps/dashboard/src/**/*.tsx"],
      excludeFiles: ["**/data-table/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            ...BASE_IMPORTS,
            paths: [...BASE_PATHS, COLUMN_DEF_PATH],
            patterns: [...BASE_IMPORTS.patterns, LUCIDE_PATTERN],
          },
        ],
      },
    },
    {
      files: ["apps/dashboard/src/**/data-table/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: BASE_PATHS,
            patterns: [...BASE_IMPORTS.patterns, LUCIDE_PATTERN],
          },
        ],
      },
    },
    {
      files: ["apps/status-page/src/**/*.ts", "apps/status-page/src/**/*.tsx"],
      excludeFiles: ["**/data-table/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            ...BASE_IMPORTS,
            paths: [...BASE_PATHS, COLUMN_DEF_PATH, ...APP_ROUTER_PATHS],
          },
        ],
      },
    },
    {
      files: ["apps/status-page/src/**/data-table/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          { ...BASE_IMPORTS, paths: [...BASE_PATHS, ...APP_ROUTER_PATHS] },
        ],
      },
    },
    {
      // A dot-directory is outside the tsconfig program: `@/` does not
      // resolve there and nothing type-checks it.
      files: ["apps/web/src/app/.well-known/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [...BASE_PATHS, COLUMN_DEF_PATH],
            patterns: [
              ...BASE_IMPORTS.patterns,
              {
                group: ["@/**"],
                message:
                  "Path aliases do not resolve under `.well-known`. Use a relative import, and check the route by requesting it.",
              },
            ],
          },
        ],
      },
    },
    {
      // Allowed to reach the database directly. Each entry carries its reason;
      // everything else imports @openstatus/services.
      files: [
        // The db package itself, tests, seeds and one-off scripts.
        "packages/db/**",
        "**/__tests__/**",
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/test/**",
        "scripts/**",
        "apps/*/src/scripts/**",
        "packages/*/scripts/**",
        // Legacy REST API, scheduled for removal. Delete this line with it.
        "apps/server/src/routes/v1/**",
        // Infrastructure: health probes ping the client, and the Auth.js
        // adapters own the session tables.
        "apps/dashboard/src/app/api/health/route.ts",
        "apps/external-status/src/health.ts",
        "apps/server/src/routes/health.ts",
        "apps/status-page/src/app/api/health/route.ts",
        "apps/workflows/src/health.ts",
        "apps/dashboard/src/lib/auth/adapter.ts",
        "apps/status-page/src/lib/auth/adapter.ts",
        // Delivery library that services dispatches through: services depends
        // on it, so it cannot import services back.
        "packages/subscriptions/src/**",
        // The workflows client wiring, and the documented checker ingest batch
        // (one atomic db.batch(); a ServiceContext would load a workspace per check).
        "apps/workflows/src/lib/db.ts",
        "apps/workflows/src/checker/transition.ts",
      ],
      rules: { "no-restricted-imports": "off" },
    },
    {
      // The outbox writes its own SQL with the helpers `@openstatus/db`
      // re-exports but never holds a client: every function is handed its
      // handle. So the helpers are allowed and the `db` value stays banned.
      files: ["packages/outbox/src/**"],
      excludeFiles: ["**/__tests__/**", "**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              ...BASE_PATHS.filter((path) => path.name !== "@openstatus/db"),
              {
                name: "@openstatus/db",
                importNames: ["db"],
                allowTypeImports: true,
                message:
                  "The outbox package takes the handle it runs on; import the client's type only.",
              },
            ],
            patterns: BASE_IMPORTS.patterns,
          },
        ],
      },
    },
    {
      // Tests legitimately use `any` for spies/fixtures.
      files: ["**/*.test.ts", "**/__tests__/**"],
      rules: {
        "typescript/no-explicit-any": "off",
      },
    },
    {
      // Behaviour-triggered, not filename-triggered: anything opening a
      // transaction in the services layer is a mutation.
      files: ["packages/services/src/**/*.ts"],
      excludeFiles: ["**/__tests__/**", "**/*.test.ts"],
      rules: {
        "openstatus/services-mutation-guards": "error",
        "openstatus/services-audit-on-tx": "error",
        // The scope, agent and workspace rules live in the wrapper.
        "openstatus/services-draftable-through-wrapper": "error",
        // Group from the folder; non-group folders are skipped by the rule.
        "openstatus/services-scope-matches-folder": "error",
        // The package stays Edge-safe by design.
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["node:*"],
                message:
                  "@openstatus/services must stay runtime-agnostic — no node built-ins. Hand-roll the helper (see deepEqual) or move the code to a Node-only package.",
              },
              {
                group: ["@logtape/*"],
                message:
                  "logtape breaks Edge builds, and @openstatus/services stays Edge-safe. Use `console.warn`.",
              },
            ],
          },
        ],
      },
    },
    {
      // @openstatus/services runs the adapter, so it stays Edge-safe too.
      files: ["packages/alert-adapter/src/**/*.ts"],
      excludeFiles: ["**/__tests__/**", "**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: BASE_PATHS,
            patterns: [
              ...BASE_IMPORTS.patterns,
              {
                group: ["node:*"],
                message:
                  "@openstatus/alert-adapter must stay runtime-agnostic: no node built-ins. Use Web Crypto.",
              },
            ],
          },
        ],
      },
    },
    {
      // A tool's schema cannot change once agents call it, so every list tool
      // pages the same way.
      files: ["packages/services/src/agent-tools/**/*.ts"],
      excludeFiles: ["**/__tests__/**", "**/*.test.ts"],
      rules: {
        "openstatus/agent-tools-page-pagination": "error",
      },
    },
    {
      // One default page size and one reading of an absent limit or offset;
      // one way to turn an id string into a number.
      files: ["apps/server/src/routes/rpc/handlers/**/*.ts"],
      excludeFiles: ["**/__tests__/**", "**/*.test.ts"],
      rules: {
        "openstatus/rpc-handlers-page-of": "error",
        "openstatus/rpc-handlers-parse-id": "error",
      },
    },
    {
      // Verbs require a group scope; "read"/"write" are what credentials hold.
      files: ["packages/services/src/**/*.ts", "apps/server/src/**/*.ts"],
      excludeFiles: [
        "**/__tests__/**",
        "**/*.test.ts",
        "packages/services/src/auth/**",
      ],
      rules: {
        "openstatus/services-no-legacy-scope": "error",
      },
    },
    {
      // Shape-triggered: any exported function taking `ctx: ServiceContext`
      // checks a scope first, whatever its name or folder.
      files: ["packages/services/src/**/*.ts"],
      excludeFiles: [
        "**/__tests__/**",
        "**/*.test.ts",
        "**/internal.ts",
        // The scope machinery itself: requireScope, transactions, features.
        "packages/services/src/auth/**",
        "packages/services/src/context.ts",
        "packages/services/src/features.ts",
      ],
      rules: {
        "openstatus/services-verbs-require-scope": "error",
      },
    },
    {
      files: [
        "apps/dashboard/src/**/*.{ts,tsx}",
        "apps/status-page/src/**/*.{ts,tsx}",
        "apps/web/src/**/*.{ts,tsx}",
      ],
      // tsc path wildcards skip dot-directories, so those keep relative imports.
      excludeFiles: ["**/.well-known/**"],
      rules: {
        "openstatus/use-src-alias": "error",
      },
    },
    {
      // Locked files compose kit parts (docs/DESIGN.md "Where things live"). The
      // kit folders and the files that cannot use them are excluded.
      files: [
        "apps/dashboard/src/**/*.tsx",
        "apps/status-page/src/**/*.tsx",
        "apps/web/src/**/*.tsx",
      ],
      excludeFiles: [
        "apps/*/src/components/ui/**",
        "apps/*/src/components/common/**",
        "apps/*/src/components/content/**",
        "apps/web/src/content/mdx-components/**",
        // <html> and <body>, and the pages that render without the layout.
        "apps/*/src/app/layout.tsx",
        "apps/*/src/app/global-error.tsx",
        // Rendered to an image or an SVG response, not to the DOM.
        "apps/*/src/app/**/route.tsx",
        "apps/*/src/app/**/opengraph-image.tsx",
        "apps/web/src/app/api/og/**",
        "apps/dashboard/src/app/api/share/**",
        "**/*.test.tsx",
        "apps/*/src/test/**",
      ],
      rules: {
        "openstatus/ui-no-raw-html": "error",
        "openstatus/ui-no-style-props": "error",
        "openstatus/ui-no-class-helpers": "error",
      },
    },
    {
      // No reader joins the draft table; the rule skips its two owners.
      files: ["packages/**/*.{ts,tsx}", "apps/**/*.{ts,tsx}"],
      rules: {
        "openstatus/draft-table-stays-in-draft-services": "error",
      },
    },
    {
      files: ["apps/dashboard/src/**/*.tsx", "apps/dashboard/src/**/*.ts"],
      rules: {
        "openstatus/no-db-barrel-in-client": "error",
        "openstatus/no-text-link-as-child": "error",
      },
    },
    {
      // server data reaches a route's client through the query cache
      files: [
        "apps/dashboard/src/app/**/*.tsx",
        "apps/dashboard/src/app/**/*.ts",
      ],
      rules: { "openstatus/no-query-seed": "error" },
    },
  ],
});
