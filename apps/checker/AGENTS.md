# AGENTS.md — apps/checker

Go 1.27, the only non-TypeScript tier in the repo along with
`apps/private-location`. It probes customer endpoints from ~35 fly.io regions on
512 MB VMs and writes results straight to Tinybird.

Constraints:

- **Keep Go scoped to probing.** Product and workspace logic belongs in
  `packages/services`. The two sides talk through data contracts only — Tinybird
  rows and protobuf (`packages/proto`) — never shared in-process code.
- **Assertion evaluation exists twice**: `apps/checker/pkg/assertions` (Go) and
  `packages/assertions` (TypeScript). Both suites run
  `packages/assertions/parity-cases.json`, so a change on one side fails the
  other; add a case there when either evaluator changes, and run the Go side
  with `-count=1`. A missing header is not covered: Go fails every comparator,
  TypeScript compares against an empty string. Region codes live in
  `packages/regions` and arrive here as data.
- `pnpm verify` does not cover this app. Run `go test ./...` from
  `apps/checker`; CI runs it in `.github/workflows/go-tests.yml`.
- Per-phase timings (DNS, connect, TLS, TTFB, transfer) come from `httptrace`.
  They are a product surface, not diagnostics — do not drop or rename fields.
