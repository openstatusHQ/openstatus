import type {
  MonitorIncident,
  Maintenance,
  PageComponent,
  StatusReport,
  StatusReportUpdate,
} from "@openstatus/db/src/schema";
import { describe, expect, it } from "vitest";

import {
  currentImpactByComponent,
  fetchByJobType,
  fillStatusDataFor45Days,
  getEvents,
  getUptime,
  setDataByType,
  withTinybirdFallback,
} from "./statusPage.utils";

type StatusData = {
  day: string;
  count: number;
  ok: number;
  degraded: number;
  error: number;
  monitorId: string;
};

type Event = {
  id: number;
  name: string;
  from: Date;
  to: Date | null;
  type: "maintenance" | "incident" | "report";
  status: "success" | "degraded" | "error" | "info";
};

// Helper functions to create test data
function createStatusData(
  daysAgo: number,
  ok = 0,
  degraded = 0,
  error = 0,
): StatusData {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setUTCHours(0, 0, 0, 0);

  return {
    day: date.toISOString(),
    count: ok + degraded + error,
    ok,
    degraded,
    error,
    monitorId: "1",
  };
}

function createIncident(id: number, daysAgo: number, durationHours = 1): Event {
  const from = new Date();
  from.setDate(from.getDate() - daysAgo);
  from.setUTCHours(0, 0, 0, 0); // Set to midnight UTC for full-day coverage

  const to = new Date(from);
  to.setUTCHours(from.getUTCHours() + durationHours);

  return {
    id,
    name: "Downtime",
    from,
    to,
    type: "incident",
    status: "error",
  };
}

function createReport(id: number, daysAgo: number, durationHours = 2): Event {
  const from = new Date();
  from.setDate(from.getDate() - daysAgo);
  from.setUTCHours(0, 0, 0, 0); // Set to midnight UTC for full-day coverage

  const to = new Date(from);
  to.setUTCHours(from.getUTCHours() + durationHours);

  return {
    id,
    name: "Performance Issues",
    from,
    to,
    type: "report",
    status: "degraded",
  };
}

function createMaintenance(
  id: number,
  daysAgo: number,
  durationHours = 1,
): Event {
  const from = new Date();
  from.setDate(from.getDate() - daysAgo);
  from.setUTCHours(0, 0, 0, 0); // Set to midnight UTC for full-day coverage

  const to = new Date(from);
  to.setUTCHours(from.getUTCHours() + durationHours);

  return {
    id,
    name: "Scheduled Maintenance",
    from,
    to,
    type: "maintenance",
    status: "info",
  };
}

describe("setDataByType", () => {
  describe("barType: absolute", () => {
    it("should show proportional bar segments with error-only incident", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0, 2)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result).toHaveLength(1);
      expect(result[0].bar).toHaveLength(2);
      expect(result[0].bar[0].status).toBe("success");
      expect(result[0].bar[1].status).toBe("error");
      // Should have uptime and downtime segments
      expect(result[0].bar[0].height).toBeGreaterThan(0);
      expect(result[0].bar[1].height).toBeGreaterThan(0);
    });

    it("should show proportional segments with multiple event types", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0, 1),
        createReport(2, 0, 2),
        createMaintenance(3, 0, 1),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result[0].bar.length).toBeGreaterThan(1);
      // Should include info, degraded, and error segments
      const statuses = result[0].bar.map((b) => b.status);
      expect(statuses).toContain("error");
      expect(statuses).toContain("degraded");
      expect(statuses).toContain("info");
    });

    it("should keep downtime proportional to the day when maintenance is present", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createMaintenance(1, 0, 2), // 2h maintenance
        createIncident(2, 0, 1), // 1h downtime
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      const bar = result[0].bar;
      const errorHeight = bar.find((b) => b.status === "error")?.height ?? 0;
      const infoHeight = bar.find((b) => b.status === "info")?.height ?? 0;

      // 1h downtime is at most 1/24 of the day (~4.17%), never the old ~33%
      expect(errorHeight).toBeGreaterThan(0);
      expect(errorHeight).toBeLessThan(5);
      expect(errorHeight).toBeLessThan(infoHeight);
      // maintenance fills the remaining space, no green uptime
      expect(bar.some((b) => b.status === "success")).toBe(false);
      expect(errorHeight + infoHeight).toBeCloseTo(100, 5);
    });

    it("should fill the whole day for a maintenance-only day", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createMaintenance(1, 0, 2)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("info");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should fill the whole day for a report-only day", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createReport(1, 0, 2)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("degraded");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show empty bar when no data available", () => {
      const data = [createStatusData(0, 0, 0, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("empty");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show operational bar with duration cardType and no events", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("success");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show proportional status segments with mixed data and no events", () => {
      const data = [createStatusData(0, 80, 15, 5)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      expect(result[0].bar.length).toBeGreaterThan(1);
      const statuses = result[0].bar.map((b) => b.status);
      expect(statuses).toContain("success");
      expect(statuses).toContain("degraded");
      expect(statuses).toContain("error");
    });
  });

  describe("barType: dominant", () => {
    it("should show error as dominant status when incident exists", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("error");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show degraded when only reports exist", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createReport(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("degraded");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show info when only maintenance exists", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createMaintenance(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("info");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should prioritize error over other statuses", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0),
        createReport(2, 0),
        createMaintenance(3, 0),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].bar[0].status).toBe("error");
    });

    it("should show data status when no events", () => {
      const data = [createStatusData(0, 0, 100, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].bar[0].status).toBe("degraded");
    });
  });

  describe("barType: manual", () => {
    it("should show degraded when reports exist", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createReport(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("degraded");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should show info when only maintenance exists", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createMaintenance(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("info");
      expect(result[0].bar[0].height).toBe(100);
    });

    it("should ignore incidents and show success", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].bar).toHaveLength(1);
      expect(result[0].bar[0].status).toBe("success");
    });

    it("should prioritize reports over maintenance", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createReport(1, 0), createMaintenance(2, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].bar[0].status).toBe("degraded");
    });
  });

  describe("cardType: requests", () => {
    it("should show request counts for each status", () => {
      const data = [createStatusData(0, 100, 50, 10)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].card.length).toBe(3);
      expect(result[0].card.some((c) => c.value.includes("100 reqs"))).toBe(
        true,
      );
      expect(result[0].card.some((c) => c.value.includes("50 reqs"))).toBe(
        true,
      );
      expect(result[0].card.some((c) => c.value.includes("10 reqs"))).toBe(
        true,
      );
    });

    it("should format large numbers correctly", () => {
      const data = [createStatusData(0, 5000, 0, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].card[0].value).toBe("5.0k reqs");
    });

    it("should show empty card when no data", () => {
      const data = [createStatusData(0, 0, 0, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].value).toBe("");
      expect(result[0].card[0].status).toBe("empty");
    });

    it("should show event status in empty card when no data but events exist", () => {
      const data = [createStatusData(0, 0, 0, 0)];
      const events = [createIncident(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].status).toBe("error");
    });
  });

  describe("cardType: runs", () => {
    it("counts each status in runs", () => {
      const data = [createStatusData(0, 100, 50, 10)];

      const result = setDataByType({
        events: [],
        data,
        cardType: "runs",
        barType: "dominant",
      });

      expect(result[0].card.map((c) => c.value).sort()).toEqual([
        "10 runs",
        "100 runs",
        "50 runs",
      ]);
    });

    it("formats large numbers in runs", () => {
      const result = setDataByType({
        events: [],
        data: [createStatusData(0, 5000, 0, 0)],
        cardType: "runs",
        barType: "dominant",
      });

      expect(result[0].card[0].value).toBe("5.0k runs");
    });

    it("shows the event status in an empty card", () => {
      const result = setDataByType({
        events: [createIncident(1, 0)],
        data: [createStatusData(0, 0, 0, 0)],
        cardType: "runs",
        barType: "dominant",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].status).toBe("error");
    });

    it("shows an empty card when no data", () => {
      const result = setDataByType({
        events: [],
        data: [createStatusData(0, 0, 0, 0)],
        cardType: "runs",
        barType: "dominant",
      });

      expect(result[0].card).toEqual([
        expect.objectContaining({ value: "", status: "empty" }),
      ]);
    });
  });

  describe("cardType: duration", () => {
    it("should calculate duration for events", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0, 1), // 1 hour
        createReport(2, 0, 2), // 2 hours
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      expect(result[0].card.length).toBeGreaterThan(0);
      // Should have durations for error, degraded, and success
      const hasError = result[0].card.some(
        (c) => c.status === "error" && c.value.includes("h"),
      );
      const hasDegraded = result[0].card.some(
        (c) => c.status === "degraded" && c.value.includes("h"),
      );
      expect(hasError || hasDegraded).toBe(true);
    });

    it("should format duration in hours and minutes", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0, 1.5)]; // 1.5 hours = 1h 30m

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      const errorCard = result[0].card.find((c) => c.status === "error");
      expect(errorCard).toBeDefined();
      // Should contain hour notation and optionally minutes
      expect(errorCard?.value).toMatch(/\d+h(\s\d+m)?/);
    });

    it("should show success duration as remaining time", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0, 1)]; // 1 hour downtime

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      const successCard = result[0].card.find((c) => c.status === "success");
      expect(successCard).toBeDefined();
      // Success duration should be total time minus downtime
      expect(successCard?.value).toBeTruthy();
    });

    it("should exclude maintenance from success calculation", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createMaintenance(1, 0, 2)]; // 2 hours maintenance

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      const successCard = result[0].card.find((c) => c.status === "success");
      // Success should account for maintenance being excluded from total time
      expect(successCard).toBeDefined();
    });

    it("should show empty card when no data", () => {
      const data = [createStatusData(0, 0, 0, 0)];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].value).toBe("");
    });
  });

  describe("cardType: dominant", () => {
    it("should show dominant status without value", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "dominant",
        barType: "dominant",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].status).toBe("error");
      expect(result[0].card[0].value).toBe("");
    });
  });

  describe("cardType: manual", () => {
    it("should show degraded for reports", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createReport(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].card).toHaveLength(1);
      expect(result[0].card[0].status).toBe("degraded");
      expect(result[0].card[0].value).toBe("");
    });

    it("should show success when no manual events", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [createIncident(1, 0)];

      const result = setDataByType({
        events,
        data,
        cardType: "manual",
        barType: "manual",
      });

      expect(result[0].card[0].status).toBe("success");
    });
  });

  describe("event bundling", () => {
    it("should bundle more than 4 incidents into single event", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0),
        createIncident(2, 0),
        createIncident(3, 0),
        createIncident(4, 0),
        createIncident(5, 0),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      // Should have bundled incident with special id -1
      const bundledIncident = result[0].events.find((e) => e.id === -1);
      expect(bundledIncident).toBeDefined();
      expect(bundledIncident?.name).toContain("5 incidents");
    });

    it("should not bundle 4 or fewer incidents", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0),
        createIncident(2, 0),
        createIncident(3, 0),
        createIncident(4, 0),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "absolute",
      });

      // Should not have bundled incident
      const bundledIncident = result[0].events.find((e) => e.id === -1);
      expect(bundledIncident).toBeUndefined();
    });

    it("should not bundle incidents for non-absolute bar types", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events = [
        createIncident(1, 0),
        createIncident(2, 0),
        createIncident(3, 0),
        createIncident(4, 0),
        createIncident(5, 0),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      // Should not include any incidents in events array
      expect(result[0].events.length).toBe(0);
    });
  });

  describe("multiple days", () => {
    it("should handle data across multiple days", () => {
      const data = [
        createStatusData(0, 100, 0, 0),
        createStatusData(1, 80, 20, 0),
        createStatusData(2, 60, 30, 10),
      ];
      const events = [
        createIncident(1, 0),
        createReport(2, 1),
        createMaintenance(3, 2),
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result).toHaveLength(3);
      expect(result[0].bar[0].status).toBe("error"); // Day 0 has incident
      expect(result[1].bar[0].status).toBe("degraded"); // Day 1 has report
      expect(result[2].bar[0].status).toBe("info"); // Day 2 has maintenance
    });
  });

  describe("edge cases", () => {
    it("should handle empty data array", () => {
      const data: StatusData[] = [];
      const events: Event[] = [];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      expect(result).toHaveLength(0);
    });

    it("should handle events with null end date", () => {
      const data = [createStatusData(0, 100, 0, 0)];
      const events: Event[] = [
        {
          id: 1,
          name: "Ongoing Incident",
          from: new Date(),
          to: null,
          type: "incident",
          status: "error",
        },
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });

      expect(result[0].bar.some((b) => b.status === "error")).toBe(true);
    });

    it("should handle events spanning multiple days", () => {
      const data = [
        createStatusData(0, 100, 0, 0),
        createStatusData(1, 100, 0, 0),
      ];
      const from = new Date();
      from.setDate(from.getDate() - 1);
      from.setHours(12, 0, 0, 0);
      const to = new Date();
      to.setHours(12, 0, 0, 0);

      const events: Event[] = [
        {
          id: 1,
          name: "Multi-day Incident",
          from,
          to,
          type: "incident",
          status: "error",
        },
      ];

      const result = setDataByType({
        events,
        data,
        cardType: "requests",
        barType: "dominant",
      });

      // Both days should show error status
      expect(result[0].bar[0].status).toBe("error");
      expect(result[1].bar[0].status).toBe("error");
    });
  });
});

describe("fillStatusDataFor45Days", () => {
  it("should fill all 45 days", () => {
    const data: StatusData[] = [];
    const result = fillStatusDataFor45Days(data, "1");

    expect(result).toHaveLength(45);
  });

  it("should fill exactly 30 days when lookbackPeriod is 30", () => {
    const result = fillStatusDataFor45Days([], "1", 30);

    expect(result).toHaveLength(30);
  });

  it("should sort data by day oldest first", () => {
    const data: StatusData[] = [];
    const result = fillStatusDataFor45Days(data, "1");

    for (let i = 1; i < result.length; i++) {
      const prev = new Date(result[i - 1].day);
      const curr = new Date(result[i].day);
      expect(curr.getTime()).toBeGreaterThan(prev.getTime());
    }
  });

  it("should preserve existing data", () => {
    const existingData = [createStatusData(5, 100, 50, 10)];
    const result = fillStatusDataFor45Days(existingData, "1");

    expect(result).toHaveLength(45);
    const matchingDay = result.find(
      (d) => d.ok === 100 && d.degraded === 50 && d.error === 10,
    );
    expect(matchingDay).toBeDefined();
  });

  it("should fill missing days with zeros", () => {
    const existingData = [createStatusData(5, 100, 0, 0)];
    const result = fillStatusDataFor45Days(existingData, "1");

    const emptyDays = result.filter((d) => d.count === 0);
    expect(emptyDays.length).toBe(44);
  });
});

describe("getUptime", () => {
  describe("cardType: runs", () => {
    it("computes uptime from counts like requests mode", () => {
      const data = [createStatusData(0, 90, 0, 10)];
      const uptime = getUptime({
        data,
        events: [createIncident(0, 0, 24)],
        barType: "absolute",
        cardType: "runs",
      });
      expect(uptime).toBe("90%");
    });
  });

  describe("heartbeat monitors", () => {
    it("counts a silent day's incident as downtime in requests mode", () => {
      // pings only on the first and last day: a ping tally would read 100%
      const data = Array.from({ length: 10 }, (_, i) =>
        createStatusData(i, i === 0 || i === 9 ? 1 : 0, 0, 0),
      );
      const uptime = getUptime({
        data,
        events: [createIncident(1, 5, 24)],
        barType: "absolute",
        cardType: "requests",
        heartbeat: true,
      });
      expect(uptime).toBe("90%");
    });

    it("starts at the first ping, not the start of the lookback", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, i === 2 ? 1 : 0, 0, 0),
      );
      const uptime = getUptime({
        data,
        events: [createIncident(1, 1, 24)],
        barType: "absolute",
        cardType: "duration",
        heartbeat: true,
      });
      expect(uptime).toBe("66.666%");
    });

    it("starts at a mid-day incident before any ping, not at midnight", () => {
      // no pings at all: the 12h incident on day 0 is the only signal
      const data = Array.from({ length: 3 }, (_, i) => createStatusData(i));
      const from = new Date(data[0].day);
      from.setUTCHours(6);
      const to = new Date(from.getTime() + 12 * 60 * 60 * 1000);
      const uptime = getUptime({
        data,
        events: [
          {
            id: 1,
            name: "Downtime",
            from,
            to,
            type: "incident",
            status: "error",
          },
        ],
        barType: "absolute",
        cardType: "requests",
        heartbeat: true,
      });
      // covered 06:00 → 24:00 = 18h, 12h down
      expect(uptime).toBe("33.333%");
    });

    it("never pinged and no incident reads 100%", () => {
      const data = Array.from({ length: 45 }, (_, i) => createStatusData(i));
      expect(
        getUptime({
          data,
          events: [],
          barType: "dominant",
          cardType: "dominant",
          heartbeat: true,
        }),
      ).toBe("100%");
    });
  });

  describe("manual bar type", () => {
    it("should calculate uptime based on report durations", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      const events = [createReport(1, 0, 24)]; // 1 day downtime

      const uptime = getUptime({
        data,
        events,
        barType: "manual",
        cardType: "manual",
      });

      // Should be approximately 97.78% (44/45 days)
      expect(Number.parseFloat(uptime)).toBeGreaterThan(97);
      expect(Number.parseFloat(uptime)).toBeLessThan(98);
    });

    it("should only consider reports not incidents", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      const events = [createIncident(1, 0, 24)]; // Should be ignored

      const uptime = getUptime({
        data,
        events,
        barType: "manual",
        cardType: "manual",
      });

      expect(uptime).toBe("100%");
    });

    it("should clamp report durations to the lookback window and never go negative", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      // Create reports that started well before the 45-day window
      const events: Event[] = Array.from({ length: 15 }, (_, i) => {
        const from = new Date();
        from.setDate(from.getDate() - (60 + i * 30)); // 60 to 480 days ago
        const to = new Date(from);
        to.setDate(to.getDate() + 2); // each 2 days long
        return {
          id: i + 1,
          name: `Old Report ${i}`,
          from,
          to,
          type: "report" as const,
          status: "degraded" as const,
        };
      });

      const uptime = getUptime({
        data,
        events,
        barType: "manual",
        cardType: "manual",
      });

      // Reports are entirely outside the window, so uptime should be 100%
      expect(Number.parseFloat(uptime)).toBe(100);
    });

    it("should clamp partially overlapping reports to the window boundary", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      // Report started 50 days ago (before window) and ended 40 days ago (inside window)
      const from = new Date();
      from.setDate(from.getDate() - 50);
      const to = new Date();
      to.setDate(to.getDate() - 40);
      const events: Event[] = [
        {
          id: 1,
          name: "Overlapping Report",
          from,
          to,
          type: "report",
          status: "degraded",
        },
      ];

      const uptime = getUptime({
        data,
        events,
        barType: "manual",
        cardType: "manual",
      });

      // Only ~5 days should count (from window start to report end), not 10 days
      const uptimeNum = Number.parseFloat(uptime);
      expect(uptimeNum).toBeGreaterThan(85);
      expect(uptimeNum).toBeLessThan(100);
    });
  });

  describe("duration card type", () => {
    it("should calculate uptime based on incident durations", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      const events = [createIncident(1, 0, 24)]; // 1 day downtime

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "duration",
      });

      // Should be approximately 97.78% (44/45 days)
      expect(Number.parseFloat(uptime)).toBeGreaterThan(97);
      expect(Number.parseFloat(uptime)).toBeLessThan(98);
    });
    it("should ignore legacy reports (no impact rows) when calculating duration uptime", () => {
      const data = Array.from({ length: 45 }, (_, i) =>
        createStatusData(i, 100, 0, 0),
      );
      const events = [createReport(2, 0, 24)]; // Should be ignored

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "duration",
      });

      expect(uptime).toBe("100%");
    });
  });

  describe("request card type", () => {
    it("should calculate uptime based on ok vs total requests", () => {
      const data = [
        createStatusData(0, 90, 5, 5), // 95 ok, 100 total
        createStatusData(1, 100, 0, 0), // 100 ok, 100 total
      ];
      const events: Event[] = [];

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "requests",
      });

      // (90+5+100) / (90+5+5+100) = 195/200 = 97.5%
      expect(uptime).toBe("97.5%");
    });

    it("should count degraded as ok", () => {
      const data = [createStatusData(0, 80, 20, 0)];
      const events: Event[] = [];

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "requests",
      });

      expect(uptime).toBe("100%");
    });

    it("should return 100% for empty data", () => {
      const data: StatusData[] = [];
      const events: Event[] = [];

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "requests",
      });

      expect(uptime).toBe("100%");
    });

    it("should return 100% when total is zero", () => {
      const data = [createStatusData(0, 0, 0, 0)];
      const events: Event[] = [];

      const uptime = getUptime({
        data,
        events,
        barType: "absolute",
        cardType: "requests",
      });

      expect(uptime).toBe("100%");
    });
  });
});

describe("getEvents - pageComponent filtering", () => {
  // Helper to create a mock page component
  function createMockPageComponent(
    id: number,
    monitorId?: number,
  ): PageComponent {
    return {
      id,
      workspaceId: 1,
      pageId: 1,
      type: monitorId ? ("monitor" as const) : ("static" as const),
      monitorId: monitorId ?? null,
      name: `Component ${id}`,
      description: null,
      order: 0,
      groupId: null,
      groupOrder: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  // Helper to create a mock maintenance
  function createMockMaintenance(
    id: number,
    pageComponentIds: number[],
  ): Maintenance & {
    maintenancesToPageComponents: {
      pageComponent: PageComponent | null;
    }[];
  } {
    const now = new Date();
    const from = new Date(now.getTime() - 1000 * 60 * 60); // 1 hour ago
    const to = new Date(now.getTime() + 1000 * 60 * 60); // 1 hour from now

    return {
      id,
      title: `Maintenance ${id}`,
      message: "Test maintenance",
      from,
      to,
      workspaceId: 1,
      pageId: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      maintenancesToPageComponents: pageComponentIds.map((pcId) => ({
        pageComponent: createMockPageComponent(pcId, pcId * 10),
      })),
    };
  }

  // Helper to create a mock status report
  function createMockStatusReport(
    id: number,
    pageComponentIds: number[],
    status: "investigating" | "resolved" = "investigating",
  ): StatusReport & {
    statusReportsToPageComponents: {
      pageComponent: PageComponent | null;
    }[];
    statusReportUpdates: StatusReportUpdate[];
  } {
    const now = new Date();
    const updateDate = new Date(now.getTime() - 1000 * 60 * 60); // 1 hour ago

    return {
      id,
      title: `Status Report ${id}`,
      status,
      workspaceId: 1,
      pageId: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      statusReportsToPageComponents: pageComponentIds.map((pcId) => ({
        pageComponent: createMockPageComponent(pcId, pcId * 10),
      })),
      statusReportUpdates: [
        {
          id: id * 100,
          statusReportId: id,
          date: updateDate,
          status: "investigating",
          message: "Investigating the issue",
          createdBy: null,
          updatedBy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };
  }

  // Helper to create a mock incident
  function createMockIncident(id: number, monitorId: number): MonitorIncident {
    const now = new Date();
    const startedAt = new Date(now.getTime() - 1000 * 60 * 60); // 1 hour ago

    return {
      id,
      title: `Incident ${id}`,
      summary: "Test incident",
      status: "investigating",
      monitorId,
      workspaceId: 1,
      startedAt,
      acknowledgedAt: null,
      acknowledgedBy: null,
      resolvedAt: null,
      resolvedBy: null,
      incidentScreenshotUrl: null,
      recoveryScreenshotUrl: null,
      autoResolved: false,
      createdAt: startedAt,
      updatedAt: new Date(),
    };
  }

  it("should filter maintenances by pageComponentId", () => {
    const maintenances = [
      createMockMaintenance(1, [1, 2]),
      createMockMaintenance(2, [3, 4]),
      createMockMaintenance(3, [1, 5]),
    ];

    const events = getEvents({
      maintenances,
      incidents: [],
      reports: [],
      pageComponentId: 1,
      pastDays: 365,
    });

    const maintenanceEvents = events.filter((e) => e.type === "maintenance");
    expect(maintenanceEvents).toHaveLength(2);
    expect(maintenanceEvents.map((e) => e.id).sort()).toEqual([1, 3]);
  });

  it("should filter status reports by pageComponentId", () => {
    const reports = [
      createMockStatusReport(1, [1, 2]),
      createMockStatusReport(2, [3, 4]),
      createMockStatusReport(3, [1, 5]),
    ];

    const events = getEvents({
      maintenances: [],
      incidents: [],
      reports,
      pageComponentId: 1,
      pastDays: 365,
    });

    const reportEvents = events.filter((e) => e.type === "report");
    expect(reportEvents).toHaveLength(2);
    expect(reportEvents.map((e) => e.id).sort()).toEqual([1, 3]);
  });

  it("should exclude incidents for static components", () => {
    const incidents = [createMockIncident(1, 10), createMockIncident(2, 20)];

    const events = getEvents({
      maintenances: [],
      incidents,
      reports: [],
      componentType: "static",
      pastDays: 365,
    });

    const incidentEvents = events.filter((e) => e.type === "incident");
    expect(incidentEvents).toHaveLength(0);
  });

  it("should include incidents for monitor components", () => {
    const incidents = [createMockIncident(1, 10), createMockIncident(2, 20)];

    const events = getEvents({
      maintenances: [],
      incidents,
      reports: [],
      monitorId: 10,
      componentType: "monitor",
      pastDays: 365,
    });

    const incidentEvents = events.filter((e) => e.type === "incident");
    expect(incidentEvents).toHaveLength(1);
    expect(incidentEvents[0].id).toBe(1);
  });

  it("should maintain backward compatibility with monitorId filtering", () => {
    const maintenances = [
      createMockMaintenance(1, [1]),
      createMockMaintenance(2, [2]),
    ];

    const events = getEvents({
      maintenances,
      incidents: [],
      reports: [],
      monitorId: 10,
      pastDays: 365,
    });

    const maintenanceEvents = events.filter((e) => e.type === "maintenance");
    expect(maintenanceEvents).toHaveLength(1);
    expect(maintenanceEvents[0].id).toBe(1);
  });

  it("should prioritize pageComponentId over monitorId", () => {
    const maintenances = [
      createMockMaintenance(1, [1]),
      createMockMaintenance(2, [2]),
    ];

    const events = getEvents({
      maintenances,
      incidents: [],
      reports: [],
      pageComponentId: 1,
      monitorId: 20,
      pastDays: 365,
    });

    const maintenanceEvents = events.filter((e) => e.type === "maintenance");
    expect(maintenanceEvents).toHaveLength(1);
    expect(maintenanceEvents[0].id).toBe(1);
  });

  it("should return success status for resolved reports", () => {
    const reports = [createMockStatusReport(1, [1], "resolved")];

    const events = getEvents({
      maintenances: [],
      incidents: [],
      reports,
      pageComponentId: 1,
      pastDays: 365,
    });

    const reportEvents = events.filter((e) => e.type === "report");
    expect(reportEvents).toHaveLength(1);
    expect(reportEvents[0].status).toBe("success");
  });

  it("should return degraded status for unresolved reports", () => {
    const reports = [createMockStatusReport(1, [1], "investigating")];

    const events = getEvents({
      maintenances: [],
      incidents: [],
      reports,
      pageComponentId: 1,
      pastDays: 365,
    });

    const reportEvents = events.filter((e) => e.type === "report");
    expect(reportEvents).toHaveLength(1);
    expect(reportEvents[0].status).toBe("degraded");
  });
});

describe("componentImpacts", () => {
  type Impact =
    | "operational"
    | "degraded_performance"
    | "partial_outage"
    | "major_outage";

  function dayStartUTC(daysAgo: number): Date {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - daysAgo);
    d.setUTCHours(0, 0, 0, 0);
    return d;
  }

  function hoursAfter(date: Date, hours: number): Date {
    return new Date(date.getTime() + hours * 60 * 60 * 1000);
  }

  function createImpactEvent(
    id: number,
    from: Date,
    to: Date | null,
    impactIntervals: { from: Date; to: Date | null; impact: Impact }[],
  ) {
    return {
      id,
      name: `Impact Report ${id}`,
      from,
      to,
      type: "report" as const,
      status: "degraded" as const,
      impactIntervals,
    };
  }

  function createLegacyEvent(id: number, from: Date, to: Date | null) {
    return {
      id,
      name: `Legacy Report ${id}`,
      from,
      to,
      type: "report" as const,
      status: "degraded" as const,
    };
  }

  function impactComponent(id: number, monitorId?: number): PageComponent {
    return {
      id,
      workspaceId: 1,
      pageId: 1,
      type: monitorId ? ("monitor" as const) : ("static" as const),
      monitorId: monitorId ?? null,
      name: `Component ${id}`,
      description: null,
      order: 0,
      groupId: null,
      groupOrder: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  function createImpactReport(args: {
    id: number;
    status?: "investigating" | "resolved";
    components: number[];
    updates: Array<{
      id: number;
      date: Date;
      status: "investigating" | "identified" | "monitoring" | "resolved";
      impacts?: Array<{ pageComponentId: number; impact: Impact }>;
    }>;
  }) {
    return {
      id: args.id,
      title: `Status Report ${args.id}`,
      status: args.status ?? ("investigating" as const),
      workspaceId: 1,
      pageId: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      statusReportsToPageComponents: args.components.map((pcId) => ({
        pageComponent: impactComponent(pcId, pcId * 10),
      })),
      statusReportUpdates: args.updates.map((u) => ({
        id: u.id,
        statusReportId: args.id,
        date: u.date,
        status: u.status,
        message: "m",
        createdBy: null,
        updatedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        statusReportUpdateToPageComponents: (u.impacts ?? []).map((r) => ({
          pageComponentId: r.pageComponentId,
          impact: r.impact,
        })),
      })),
    };
  }

  describe("getUptime - manual mode weighting", () => {
    const day = dayStartUTC(1);
    const dayData = [createStatusData(1, 1)];

    it("legacy report (no impact rows) counts its full duration", () => {
      const events = [createLegacyEvent(1, day, hoursAfter(day, 24))];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("0%");
    });

    it("major_outage counts full downtime", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "major_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("0%");
    });

    it("partial_outage counts half downtime (weight 0.5)", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("50%");
    });

    it("degraded_performance counts as up", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          {
            from: day,
            to: hoursAfter(day, 24),
            impact: "degraded_performance",
          },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("100%");
    });

    it("operational rows count as up", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "operational" },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("100%");
    });

    it("weights each interval of a multi-update timeline", () => {
      // major 6h -> degraded 6h -> operational 12h: only the major 6h count
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 6), impact: "major_outage" },
          {
            from: hoursAfter(day, 6),
            to: hoursAfter(day, 12),
            impact: "degraded_performance",
          },
          {
            from: hoursAfter(day, 12),
            to: hoursAfter(day, 24),
            impact: "operational",
          },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("75%");
    });

    it("partial_outage intervals count half in a multi-update timeline", () => {
      // major 6h (6h down) -> partial 6h (3h down) -> operational 12h
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 6), impact: "major_outage" },
          {
            from: hoursAfter(day, 6),
            to: hoursAfter(day, 12),
            impact: "partial_outage",
          },
          {
            from: hoursAfter(day, 12),
            to: hoursAfter(day, 24),
            impact: "operational",
          },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("62.5%");
    });

    it("mixes legacy and impact reports in one period", () => {
      const day2 = dayStartUTC(2);
      const data = [createStatusData(2, 1), createStatusData(1, 1)];
      const events = [
        createLegacyEvent(1, day2, hoursAfter(day2, 24)),
        createImpactEvent(2, day, hoursAfter(day, 24), [
          {
            from: day,
            to: hoursAfter(day, 24),
            impact: "degraded_performance",
          },
        ]),
      ];
      expect(
        getUptime({ data, events, barType: "manual", cardType: "manual" }),
      ).toBe("50%");
    });

    it("overlapping legacy reports count once and never go negative", () => {
      const events = [
        createLegacyEvent(1, day, hoursAfter(day, 24)),
        createLegacyEvent(2, day, hoursAfter(day, 24)),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("0%");
    });

    it("partially overlapping reports merge their downtime", () => {
      const day2 = dayStartUTC(2);
      const data = [createStatusData(2, 1), createStatusData(1, 1)];
      // 0-24h and 12-36h overlap by 12h: 36h downtime over 48h, not 48h
      const events = [
        createLegacyEvent(1, day2, hoursAfter(day2, 24)),
        createLegacyEvent(2, hoursAfter(day2, 12), hoursAfter(day2, 36)),
      ];
      expect(
        getUptime({ data, events, barType: "manual", cardType: "manual" }),
      ).toBe("25%");
    });

    it("overlapping partial_outage reports take the worst weight, not the sum", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
        ]),
        createImpactEvent(2, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("50%");
    });

    it("overlapping legacy and partial_outage reports take the worst weight", () => {
      const events = [
        createLegacyEvent(1, day, hoursAfter(day, 24)),
        createImpactEvent(2, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: dayData,
          events,
          barType: "manual",
          cardType: "manual",
        }),
      ).toBe("0%");
    });
  });

  describe("getUptime - duration mode impact downtime", () => {
    const day = dayStartUTC(1);
    const day2 = dayStartUTC(2);
    const twoDayData = [createStatusData(2, 1), createStatusData(1, 1)];

    function createIncidentEvent(id: number, from: Date, to: Date | null) {
      return {
        id,
        name: "Downtime",
        from,
        to,
        type: "incident" as const,
        status: "error" as const,
      };
    }

    it("major_outage report intervals count as downtime", () => {
      const events = [
        createImpactEvent(1, day2, hoursAfter(day2, 24), [
          { from: day2, to: hoursAfter(day2, 24), impact: "major_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("50%");
    });

    it("partial_outage report intervals count half", () => {
      const events = [
        createImpactEvent(1, day2, hoursAfter(day2, 24), [
          { from: day2, to: hoursAfter(day2, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("75%");
    });

    it("degraded_performance report intervals count as up", () => {
      const events = [
        createImpactEvent(1, day2, hoursAfter(day2, 24), [
          {
            from: day2,
            to: hoursAfter(day2, 24),
            impact: "degraded_performance",
          },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("100%");
    });

    it("incident and overlapping major_outage report count once", () => {
      const events = [
        createIncidentEvent(1, day2, hoursAfter(day2, 24)),
        createImpactEvent(2, day2, hoursAfter(day2, 24), [
          { from: day2, to: hoursAfter(day2, 24), impact: "major_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("50%");
    });

    it("incident downtime wins over an overlapping partial_outage report", () => {
      const events = [
        createIncidentEvent(1, day2, hoursAfter(day2, 24)),
        createImpactEvent(2, day2, hoursAfter(day2, 24), [
          { from: day2, to: hoursAfter(day2, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("50%");
    });

    it("legacy reports stay ignored alongside impact reports", () => {
      const events = [
        createLegacyEvent(1, day2, hoursAfter(day2, 24)),
        createImpactEvent(2, day, hoursAfter(day, 12), [
          { from: day, to: hoursAfter(day, 12), impact: "major_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("75%");
    });
  });

  describe("getUptime - duration mode probe downtime", () => {
    const day2 = dayStartUTC(2);
    // day 2: 6 of 24 hourly checks failed; day 1: all ok
    const twoDayData = [createStatusData(2, 18, 0, 6), createStatusData(1, 24)];
    const incident = {
      id: 1,
      name: "Downtime",
      from: hoursAfter(day2, 6),
      to: hoursAfter(day2, 12),
      type: "incident" as const,
      status: "error" as const,
    };

    it("public monitor: incident covering the failed checks counts once", () => {
      // pre-fix the day-wide probe weight stacked on the incident: 10.5h/48h
      expect(
        getUptime({
          data: twoDayData,
          events: [incident],
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("87.5%");
    });

    it("public monitor: failed checks without an incident do not count", () => {
      expect(
        getUptime({
          data: twoDayData,
          events: [],
          barType: "absolute",
          cardType: "duration",
        }),
      ).toBe("100%");
    });

    it("private-only monitor: failed checks count since probes never open incidents", () => {
      expect(
        getUptime({
          data: twoDayData,
          events: [],
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("87.5%");
    });

    it("private-only monitor: incident covering the failed checks counts once", () => {
      const fullDay = { ...incident, from: day2, to: hoursAfter(day2, 24) };
      expect(
        getUptime({
          data: twoDayData,
          events: [fullDay],
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("50%");
    });

    it("private-only monitor: incident on another day adds to the failed checks", () => {
      const day1 = dayStartUTC(1);
      const other = { ...incident, from: day1, to: hoursAfter(day1, 12) };
      // 6h probe (day 2) + 12h incident (day 1) = 18h / 48h
      expect(
        getUptime({
          data: twoDayData,
          events: [other],
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("62.5%");
    });

    it("private-only monitor: worst weight wins between a report and failed checks", () => {
      // partial_outage (0.5) across day 2 outweighs the 0.25 probe error ratio
      const events = [
        createImpactEvent(1, day2, hoursAfter(day2, 24), [
          { from: day2, to: hoursAfter(day2, 24), impact: "partial_outage" },
        ]),
      ];
      expect(
        getUptime({
          data: twoDayData,
          events,
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("75%");
    });

    it("private-only monitor: degraded checks count as up", () => {
      expect(
        getUptime({
          data: [createStatusData(2, 18, 6, 0), createStatusData(1, 24)],
          events: [],
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("100%");
    });

    it("private-only monitor: a day without checks adds no downtime", () => {
      expect(
        getUptime({
          data: [createStatusData(2, 0, 0, 0), createStatusData(1, 24)],
          events: [],
          barType: "absolute",
          cardType: "duration",
          privateLocationOnly: true,
        }),
      ).toBe("100%");
    });

    it("flag is ignored in requests mode", () => {
      for (const privateLocationOnly of [true, false]) {
        expect(
          getUptime({
            data: twoDayData,
            events: [],
            barType: "absolute",
            cardType: "requests",
            privateLocationOnly,
          }),
        ).toBe("87.5%");
      }
    });

    it("flag is ignored in manual mode: reports only", () => {
      expect(
        getUptime({
          data: twoDayData,
          events: [incident],
          barType: "manual",
          cardType: "manual",
          privateLocationOnly: true,
        }),
      ).toBe("100%");
    });
  });

  describe("getEvents - impact projection", () => {
    const day = dayStartUTC(1);

    it("projects the filtered component's own timeline and status", () => {
      const report = createImpactReport({
        id: 1,
        components: [1, 2],
        updates: [
          {
            id: 100,
            date: day,
            status: "investigating",
            impacts: [
              { pageComponentId: 1, impact: "major_outage" },
              { pageComponentId: 2, impact: "degraded_performance" },
            ],
          },
        ],
      });

      const apiEvents = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
        pageComponentId: 1,
      });
      expect(apiEvents).toHaveLength(1);
      expect(apiEvents[0].status).toBe("error");
      expect(apiEvents[0].impactIntervals).toHaveLength(1);
      expect(apiEvents[0].impactIntervals?.[0].impact).toBe("major_outage");

      const webEvents = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
        pageComponentId: 2,
      });
      expect(webEvents[0].status).toBe("degraded");
      expect(webEvents[0].impactIntervals?.[0].impact).toBe(
        "degraded_performance",
      );
    });

    it("page-level projection takes the worst impact across components", () => {
      const report = createImpactReport({
        id: 1,
        components: [1, 2],
        updates: [
          {
            id: 100,
            date: day,
            status: "investigating",
            impacts: [
              { pageComponentId: 1, impact: "major_outage" },
              { pageComponentId: 2, impact: "degraded_performance" },
            ],
          },
        ],
      });

      const events = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
      });
      expect(events[0].status).toBe("error");
      expect(events[0].impactIntervals?.[0].impact).toBe("major_outage");
    });

    it("legacy reports carry no impactIntervals and stay degraded", () => {
      const report = createImpactReport({
        id: 1,
        components: [1],
        updates: [{ id: 100, date: day, status: "investigating" }],
      });

      const events = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
        pageComponentId: 1,
      });
      expect(events[0].status).toBe("degraded");
      expect(events[0].impactIntervals).toBeUndefined();
    });

    it("an active report whose component recovered reads success", () => {
      const report = createImpactReport({
        id: 1,
        components: [1],
        updates: [
          {
            id: 100,
            date: day,
            status: "investigating",
            impacts: [{ pageComponentId: 1, impact: "partial_outage" }],
          },
          {
            id: 101,
            date: hoursAfter(day, 2),
            status: "identified",
            impacts: [{ pageComponentId: 1, impact: "operational" }],
          },
        ],
      });

      const events = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
        pageComponentId: 1,
      });
      expect(events[0].status).toBe("success");
      // prior interval closed at the second update
      expect(events[0].impactIntervals?.[0].to?.getTime()).toBe(
        hoursAfter(day, 2).getTime(),
      );
    });

    it("clamps open intervals to the resolved event end", () => {
      const report = createImpactReport({
        id: 1,
        status: "resolved",
        components: [1],
        updates: [
          {
            id: 100,
            date: day,
            status: "investigating",
            impacts: [{ pageComponentId: 1, impact: "major_outage" }],
          },
          {
            id: 101,
            date: hoursAfter(day, 3),
            status: "resolved",
            impacts: [{ pageComponentId: 1, impact: "operational" }],
          },
        ],
      });

      const events = getEvents({
        maintenances: [],
        incidents: [],
        reports: [report],
        pageComponentId: 1,
      });
      expect(events[0].status).toBe("success");
      const intervals = events[0].impactIntervals ?? [];
      expect(intervals).toHaveLength(2);
      expect(intervals[0].impact).toBe("major_outage");
      expect(intervals[0].to?.getTime()).toBe(hoursAfter(day, 3).getTime());
      // trailing operational interval clamped to the event end, not open
      expect(intervals[1].to?.getTime()).toBe(hoursAfter(day, 3).getTime());
    });
  });

  describe("setDataByType - manual mode colors", () => {
    const day = dayStartUTC(1);
    const dayData = [createStatusData(1, 1)];

    function manualBarStatus(
      events: Parameters<typeof setDataByType>[0]["events"],
    ) {
      const result = setDataByType({
        events,
        data: dayData,
        cardType: "manual",
        barType: "manual",
      });
      return result[0].bar[0].status;
    }

    it("legacy report day stays degraded", () => {
      expect(
        manualBarStatus([createLegacyEvent(1, day, hoursAfter(day, 24))]),
      ).toBe("degraded");
    });

    it("major_outage day renders error", () => {
      expect(
        manualBarStatus([
          createImpactEvent(1, day, hoursAfter(day, 24), [
            { from: day, to: hoursAfter(day, 24), impact: "major_outage" },
          ]),
        ]),
      ).toBe("error");
    });

    it("partial_outage day renders degraded", () => {
      expect(
        manualBarStatus([
          createImpactEvent(1, day, hoursAfter(day, 24), [
            { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
          ]),
        ]),
      ).toBe("degraded");
    });

    it("carries the day's worst impact for the hover card label", () => {
      const result = setDataByType({
        events: [
          createImpactEvent(1, day, hoursAfter(day, 24), [
            { from: day, to: hoursAfter(day, 24), impact: "partial_outage" },
          ]),
        ],
        data: dayData,
        cardType: "manual",
        barType: "manual",
      });
      expect(result[0].card[0].status).toBe("degraded");
      expect(result[0].card[0].impact).toBe("partial_outage");
    });

    it("legacy report day carries no impact (generic label)", () => {
      const result = setDataByType({
        events: [createLegacyEvent(1, day, hoursAfter(day, 24))],
        data: dayData,
        cardType: "manual",
        barType: "manual",
      });
      expect(result[0].card[0].status).toBe("degraded");
      expect(result[0].card[0].impact).toBeUndefined();
    });

    it("operational-only day renders success", () => {
      expect(
        manualBarStatus([
          createImpactEvent(1, day, hoursAfter(day, 24), [
            { from: day, to: hoursAfter(day, 24), impact: "operational" },
          ]),
        ]),
      ).toBe("success");
    });
  });

  describe("setDataByType - absolute bar impact proportions", () => {
    const day = dayStartUTC(1);
    const dayData = [createStatusData(1, 100)];

    it("colors only the major_outage slice red, not the full report", () => {
      // 1h major + 23h degraded: error keeps its true 1/24 share
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 1), impact: "major_outage" },
          {
            from: hoursAfter(day, 1),
            to: hoursAfter(day, 24),
            impact: "degraded_performance",
          },
        ]),
      ];

      const result = setDataByType({
        events,
        data: dayData,
        cardType: "requests",
        barType: "absolute",
      });

      const bar = result[0].bar;
      const errorHeight = bar.find((b) => b.status === "error")?.height ?? 0;
      const degradedHeight =
        bar.find((b) => b.status === "degraded")?.height ?? 0;
      expect(errorHeight).toBeCloseTo(100 / 24, 1);
      expect(degradedHeight).toBeCloseTo(100 - 100 / 24, 1);
      expect(errorHeight + degradedHeight).toBeCloseTo(100, 5);
    });

    it("shows uptime vs downtime when the only slice is an outage", () => {
      // 1h major then operational: 23h green, 1h red — not a full red day
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 1), impact: "major_outage" },
          {
            from: hoursAfter(day, 1),
            to: hoursAfter(day, 24),
            impact: "operational",
          },
        ]),
      ];

      const result = setDataByType({
        events,
        data: dayData,
        cardType: "requests",
        barType: "absolute",
      });

      const bar = result[0].bar;
      expect(bar.find((b) => b.status === "success")?.height).toBeCloseTo(
        100 - 100 / 24,
        1,
      );
      expect(bar.find((b) => b.status === "error")?.height).toBeCloseTo(
        100 / 24,
        1,
      );
    });
  });

  describe("setDataByType - duration card impact buckets", () => {
    const day = dayStartUTC(1);
    const dayData = [createStatusData(1, 100)];

    function createIncidentEvent(id: number, from: Date, to: Date | null) {
      return {
        id,
        name: "Downtime",
        from,
        to,
        type: "incident" as const,
        status: "error" as const,
      };
    }

    function cardMap(
      events: Parameters<typeof setDataByType>[0]["events"],
      data = dayData,
    ) {
      const result = setDataByType({
        events,
        data,
        cardType: "duration",
        barType: "absolute",
      });
      return new Map(result[0].card.map((c) => [c.status, c.value]));
    }

    it("puts a major_outage report into the error bucket, not degraded", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 2), [
          { from: day, to: hoursAfter(day, 2), impact: "major_outage" },
        ]),
      ];

      const card = cardMap(events);
      expect(card.get("error")).toBe("2h");
      expect(card.get("success")).toBe("22h");
      expect(card.has("degraded")).toBe(false);
    });

    it("splits mixed impact report intervals into error, degraded, and success", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 24), [
          { from: day, to: hoursAfter(day, 1), impact: "major_outage" },
          {
            from: hoursAfter(day, 1),
            to: hoursAfter(day, 3),
            impact: "partial_outage",
          },
          {
            from: hoursAfter(day, 3),
            to: hoursAfter(day, 4),
            impact: "degraded_performance",
          },
          {
            from: hoursAfter(day, 4),
            to: hoursAfter(day, 24),
            impact: "operational",
          },
        ]),
      ];

      const card = cardMap(events);
      expect(card.get("error")).toBe("1h");
      expect(card.get("degraded")).toBe("3h");
      expect(card.get("success")).toBe("20h");
    });

    it("puts partial_outage / degraded_performance reports into degraded only", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 2), [
          { from: day, to: hoursAfter(day, 1), impact: "partial_outage" },
          {
            from: hoursAfter(day, 1),
            to: hoursAfter(day, 2),
            impact: "degraded_performance",
          },
        ]),
      ];

      const card = cardMap(events);
      expect(card.get("degraded")).toBe("2h");
      expect(card.get("success")).toBe("22h");
      expect(card.has("error")).toBe(false);
    });

    it("keeps legacy reports (no impactIntervals) in degraded", () => {
      const events = [createLegacyEvent(1, day, hoursAfter(day, 2))];

      const card = cardMap(events);
      expect(card.get("degraded")).toBe("2h");
      expect(card.get("success")).toBe("22h");
      expect(card.has("error")).toBe(false);
    });

    it("treats empty impactIntervals as full-day success", () => {
      const events = [createImpactEvent(1, day, hoursAfter(day, 2), [])];

      const card = cardMap(events);
      expect(card.get("success")).toBe("24h");
      expect(card.has("error")).toBe(false);
      expect(card.has("degraded")).toBe(false);
    });

    it("merges overlapping monitor incident and major_outage report without double-counting", () => {
      const events = [
        createIncidentEvent(1, day, hoursAfter(day, 2)),
        createImpactEvent(2, hoursAfter(day, 1), hoursAfter(day, 3), [
          {
            from: hoursAfter(day, 1),
            to: hoursAfter(day, 3),
            impact: "major_outage",
          },
        ]),
      ];

      const card = cardMap(events);
      expect(card.get("error")).toBe("3h");
      expect(card.get("success")).toBe("21h");
      expect(card.has("degraded")).toBe(false);
    });

    it("uses major_outage slice duration even when dayData.error is non-zero with no incident", () => {
      const events = [
        createImpactEvent(1, day, hoursAfter(day, 2), [
          { from: day, to: hoursAfter(day, 2), impact: "major_outage" },
        ]),
      ];

      const card = cardMap(events, [createStatusData(1, 90, 0, 10)]);
      expect(card.get("error")).toBe("2h");
      expect(card.get("success")).toBe("22h");
      expect(card.has("degraded")).toBe(false);
    });
  });

  describe("currentImpactByComponent", () => {
    const day = dayStartUTC(1);

    it("latest update naming a component wins; resolve clears", () => {
      const report = createImpactReport({
        id: 1,
        components: [1, 2],
        updates: [
          {
            id: 100,
            date: day,
            status: "investigating",
            impacts: [
              { pageComponentId: 1, impact: "major_outage" },
              { pageComponentId: 2, impact: "degraded_performance" },
            ],
          },
          {
            id: 101,
            date: hoursAfter(day, 1),
            status: "identified",
            impacts: [{ pageComponentId: 1, impact: "partial_outage" }],
          },
        ],
      });

      const current = currentImpactByComponent(report);
      expect(current.get(1)).toBe("partial_outage");
      expect(current.get(2)).toBe("degraded_performance");
    });

    it("returns an empty map for legacy reports", () => {
      const report = createImpactReport({
        id: 1,
        components: [1],
        updates: [{ id: 100, date: day, status: "investigating" }],
      });
      expect(currentImpactByComponent(report).size).toBe(0);
    });
  });
});

describe("withTinybirdFallback", () => {
  it("returns ok with data when the read resolves in time", async () => {
    const result = await withTinybirdFallback(async () => ({ data: [1, 2] }));
    expect(result).toEqual({ ok: true, data: { data: [1, 2] } });
  });

  it("falls back when the read throws", async () => {
    const result = await withTinybirdFallback(async () => {
      throw new Error("tinybird down");
    });
    expect(result).toEqual({ ok: false, data: null });
  });

  it("falls back when the read exceeds the timeout", async () => {
    // keep a handle on the slow read's timer so it can be cleared before
    // the test ends
    let slowRead!: ReturnType<typeof setTimeout>;
    const result = await withTinybirdFallback(
      () =>
        new Promise((resolve) => {
          slowRead = setTimeout(resolve, 50);
        }),
      10,
    );
    clearTimeout(slowRead);
    expect(result).toEqual({ ok: false, data: null });
  });
});

describe("fetchByJobType", () => {
  const component = (id: number, jobType: string) => ({
    monitor: { id, jobType },
  });

  it("queries each job type once, only with its own monitors", async () => {
    const calls: { type: string; monitorIds: string[] }[] = [];
    await fetchByJobType(
      [component(1, "http"), component(2, "tcp"), component(3, "http")],
      (type) =>
        async ({ monitorIds }) => {
          calls.push({ type, monitorIds });
          return { data: [] };
        },
    );

    expect(calls).toEqual([
      { type: "http", monitorIds: ["1", "3"] },
      { type: "tcp", monitorIds: ["2"] },
    ]);
  });

  it("skips job types the pipes don't cover", async () => {
    const types: string[] = [];
    await fetchByJobType([component(1, "udp")], (type) => async () => {
      types.push(type);
      return { data: [] };
    });
    expect(types).toEqual([]);
  });

  it("queries heartbeat monitors through their own pipe", async () => {
    const calls: string[] = [];
    await fetchByJobType([component(4, "heartbeat")], (type) => async () => {
      calls.push(type);
      return { data: [] };
    });
    expect(calls).toEqual(["heartbeat"]);
  });

  it("skips a type whose procedure is null", async () => {
    const result = await fetchByJobType(
      [component(1, "http"), component(2, "heartbeat")],
      (type) =>
        type === "heartbeat"
          ? null
          : async () => ({ data: [{ monitorId: "1" }] }),
    );
    expect([...result.keys()]).toEqual(["1"]);
  });

  it("groups rows from every pipe by monitor id, keeping order", async () => {
    const rows: Record<string, { monitorId: string; day: string }[]> = {
      http: [
        { monitorId: "1", day: "a" },
        { monitorId: "3", day: "a" },
        { monitorId: "1", day: "b" },
      ],
      dns: [{ monitorId: "2", day: "a" }],
    };
    const result = await fetchByJobType(
      [component(1, "http"), component(2, "dns"), component(3, "http")],
      (type) => async () => ({ data: rows[type] ?? [] }),
    );

    expect(result.get("1")?.map((r) => r.day)).toEqual(["a", "b"]);
    expect(result.get("2")).toEqual([{ monitorId: "2", day: "a" }]);
    expect(result.get("3")).toHaveLength(1);
    expect(result.has("4")).toBe(false);
  });

  it("propagates a pipe failure so withTinybirdFallback can catch it", async () => {
    await expect(
      fetchByJobType([component(1, "http")], () => async () => {
        throw new Error("tinybird down");
      }),
    ).rejects.toThrow("tinybird down");
  });
});
