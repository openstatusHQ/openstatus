# AGENTS.md — apps/checker

Go, probing customer endpoints from ~35 fly.io regions on 512 MB VMs and
writing results straight to Tinybird. `pnpm verify` does not cover it: run
`go test ./...` here.

- **Keep Go scoped to probing.** The two sides talk through data contracts only
  (Tinybird rows, protobuf in `packages/proto`), never shared in-process code.
- **Assertion evaluation exists twice**: `apps/checker/pkg/assertions` and
  `packages/assertions`. Add a case to `packages/assertions/parity-cases.json`
  when either changes, and run the Go side with `-count=1`. A missing header is
  not covered: Go fails every comparator, TypeScript compares against an empty
  string.
- Per-phase timings (DNS, connect, TLS, TTFB, transfer) are a product surface,
  not diagnostics. Do not drop or rename fields.
