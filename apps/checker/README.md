# OpenStatus Checker

The checker service to ping external service.

It pings the service and save thedata to the tinybird

## How to run

```bash
go run cmd/main.go
```

you can also set the env variable

```fish
set CRON_SECRET YOLO
set CLOUD_PROVIDER local
set TINYBIRD_TOKEN random
```

## How to build

```bash
go build -o checker *.go
```

## How to run in docker

```bash
docker build -t checker .
docker run -p 8080:8080 checker
```

## How to deploy

```bash
fly deploy
```

## Deploy to all region

```bash
fly scale count 35 --region   ams,arn,atl,bog,bom,bos,cdg,den,dfw,ewr,eze,fra,gdl,gig,gru,hkg,iad,jnb,lax,lhr,mad,mia,nrt,ord,otp,phx,qro,scl,sjc,sea,sin,syd,waw,yul,yyz
```

## Deploy to your own infra

Use our docker image

<https://github.com/openstatusHQ/openstatus/pkgs/container/checker>

### Private and internal targets

The checker refuses to connect to private and internal addresses: loopback,
RFC 1918, carrier-grade NAT, link-local (including `169.254.169.254`), IPv6
unique-local and link-local, and other reserved ranges. The check runs on the
address actually dialled, so a hostname that resolves to one of them, or a
redirect to one, is refused too. A blocked probe reports "Target resolves to a
private or internal address".

Set `ALLOW_PRIVATE_TARGETS=true` to probe your own network. That lets a probe
reach anything the checker itself can reach, so leave it off where people you
do not fully trust can create monitors.

While the guard is on, HTTP probes and the OTLP metric export ignore
`HTTP_PROXY` and `HTTPS_PROXY` and connect directly: the address check cannot see
past a proxy.

The guard also covers the OTLP metric export, so a collector on a private address
is refused unless `ALLOW_PRIVATE_TARGETS=true`. The export has a fixed 10 second
limit and verifies TLS against the system trust store: the
`OTEL_EXPORTER_OTLP_*` timeout, certificate and client key variables do not apply
to it.
