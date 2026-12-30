# AGENTS.md — apps/external-status

Same build as `apps/workflows`; a dependency that cannot be bundled joins the
externals in `tsdown.config.ts` and `apps/external-status/scripts/sidecar-package.mjs`.

Jobs run on the in-process scheduler in `src/scheduler.ts`, not an HTTP
trigger. Nothing wakes the machine, so it must never auto-stop. A rolling
deploy briefly overlaps two machines, so jobs must tolerate a duplicate run:
the tick claim in `src/external-status-detect.ts` is per process, not global.
