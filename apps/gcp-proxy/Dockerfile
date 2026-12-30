FROM golang:1.27.3-alpine AS builder

WORKDIR /go/src/app

ENV CGO_ENABLED=0
ENV GOOS=linux
ARG TARGETARCH
ENV GOARCH=${TARGETARCH}

COPY go.* ./
RUN go mod download

COPY . .
RUN go build -trimpath -ldflags "-s -w" -o /gcp-proxy .

FROM scratch

COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=builder /gcp-proxy /opt/bin/gcp-proxy

EXPOSE 8080

CMD ["/opt/bin/gcp-proxy"]
