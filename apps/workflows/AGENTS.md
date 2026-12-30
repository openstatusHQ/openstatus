# AGENTS.md — apps/workflows

Runs on Node, through oxc-node in dev and as a tsdown bundle in production.

- A dependency with a native addon or CJS `__dirname` reads cannot be bundled:
  it joins the externals in `tsdown.config.ts` and in
  `apps/workflows/scripts/sidecar-package.mjs`, which writes the side-car's
  pinned `package.json`.
- The tests in a file share `process.env`. Never drive a branch by assigning to
  it mid-test; resolve config once at module scope and pass it in, so
  "credential missing" is a value a test hands you.
