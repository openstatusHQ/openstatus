import { describe, expect, test } from "vitest";

import {
  decodeBody,
  getPreset,
  listPresets,
  mapEvent,
  verifyRequest,
} from "../index";
import { hmac } from "./sign";

const SECRET = "test-signing-secret";

async function signedHeaders(
  preset: ReturnType<typeof listPresets>[number],
): Promise<Record<string, string>> {
  const { verify, fixture } = preset;
  if (verify.mode === "token" || !verify.header) return fixture.headers;
  const value =
    verify.mode === "header"
      ? SECRET
      : await hmac(SECRET, fixture.body, verify.encoding);
  return {
    ...fixture.headers,
    [verify.header]: `${verify.prefix ?? ""}${value}`,
  };
}

describe("presets", () => {
  test("every kind has a preset", () => {
    expect(listPresets().map((p) => p.kind)).toEqual([
      "alertmanager",
      "grafana",
      "sentry",
      "webhook",
    ]);
    expect(getPreset("unknown")).toBeUndefined();
  });

  test.each(listPresets())("$kind fixture runs end to end", async (preset) => {
    const headers = await signedHeaders(preset);
    const signingSecret = preset.verify.mode === "token" ? null : SECRET;
    expect(
      await verifyRequest({
        verify: preset.verify,
        signingSecret,
        headers,
        rawBody: preset.fixture.body,
      }),
    ).toEqual({ ok: true });

    const body = decodeBody(preset.decode, preset.fixture.body);

    if (preset.kind === "webhook") {
      expect(preset.mapping).toBeNull();
      return;
    }
    if (!preset.mapping) throw new Error(`${preset.kind} has no mapping`);

    const { alerts } = mapEvent({ mapping: preset.mapping, body, headers });
    expect(alerts.length).toBeGreaterThan(0);
    for (const alert of alerts) {
      expect(alert.dedupKey).not.toBe("");
      if (alert.action === "trigger") expect(alert.title).not.toBe("");
    }
  });

  test("alertmanager maps firing and resolved alerts", () => {
    const preset = getPreset("alertmanager");
    if (!preset?.mapping) throw new Error("missing preset");
    const result = mapEvent({
      mapping: preset.mapping,
      body: decodeBody("json", preset.fixture.body),
      headers: preset.fixture.headers,
    });
    expect(result.ignored).toBe(0);
    expect(result.alerts).toMatchObject([
      {
        action: "trigger",
        dedupKey: "c3a5b6f0e1d24a7b",
        title: "HighErrorRate",
        severity: "critical",
        labels: { instance: "checkout-api-0:8080" },
      },
      { action: "resolve", dedupKey: "9d81e4c27b03f5aa" },
    ]);
  });

  test.each(["alertmanager", "grafana"])(
    "%s keeps an info severity",
    (kind) => {
      const preset = getPreset(kind);
      if (!preset?.mapping) throw new Error("missing preset");
      const body = JSON.parse(preset.fixture.body);
      body.alerts[0].labels.severity = "info";
      const [first] = mapEvent({
        mapping: preset.mapping,
        body,
        headers: preset.fixture.headers,
      }).alerts;
      expect(first?.severity).toBe("info");
    },
  );

  test("sentry maps an issue alert and skips other resources", () => {
    const preset = getPreset("sentry");
    if (!preset?.mapping) throw new Error("missing preset");
    const body = decodeBody("json", preset.fixture.body);
    expect(
      mapEvent({
        mapping: preset.mapping,
        body,
        headers: preset.fixture.headers,
      }).alerts,
    ).toMatchObject([
      {
        action: "trigger",
        dedupKey: "4512345678",
        severity: "major",
        title:
          "TypeError: Cannot read properties of undefined (reading 'total')",
      },
    ]);
    expect(
      mapEvent({
        mapping: preset.mapping,
        body,
        headers: { ...preset.fixture.headers, "sentry-hook-resource": "issue" },
      }),
    ).toEqual({ alerts: [], ignored: 1 });
  });
});
