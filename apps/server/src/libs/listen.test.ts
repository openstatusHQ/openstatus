import { connect } from "node:net";
import type { AddressInfo } from "node:net";

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { afterEach, describe, expect, test } from "vitest";

import { listenOptions } from "./listen";

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
});

async function start(): Promise<AddressInfo> {
  const app = new Hono().get("/ping", (c) => c.text("pong"));
  return await new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, ...listenOptions(0) }, (info) =>
      resolve(info),
    );
    close = () => server.close();
  });
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

describe("listenOptions", () => {
  test("binds IPv4 only, so the private IPv6 network cannot reach the server", async () => {
    const info = await start();

    expect(info.family).toBe("IPv4");
    expect(info.address).toBe("0.0.0.0");
    expect(await canConnect("127.0.0.1", info.port)).toBe(true);
    expect(await canConnect("::1", info.port)).toBe(false);
  });

  test("serves requests over IPv4", async () => {
    const info = await start();

    const res = await fetch(`http://127.0.0.1:${info.port}/ping`);
    expect(await res.text()).toBe("pong");
  });
});
