import { Region } from "@openstatus/proto/monitor/v1";
import {
  AVAILABLE_REGIONS,
  GCP_REGIONS,
  RAILWAY_REGIONS,
} from "@openstatus/regions";
import { describe, expect, test } from "vitest";

import {
  regionToString,
  regionsToStrings,
  stringToRegion,
  stringsToRegions,
  validateRegions,
} from "./regions";

describe("region converter", () => {
  describe("Railway regions", () => {
    const cases: Array<[string, Region]> = [
      ["railway_us-west2", Region.RAILWAY_US_WEST2],
      ["railway_us-east4-eqdc4a", Region.RAILWAY_US_EAST4],
      ["railway_europe-west4-drams3a", Region.RAILWAY_EUROPE_WEST4],
      ["railway_asia-southeast1-eqsg3a", Region.RAILWAY_ASIA_SOUTHEAST1],
    ];

    for (const [db, proto] of cases) {
      test(`stringToRegion(${db}) → enum`, () => {
        expect(stringToRegion(db)).toBe(proto);
      });
    }

    for (const [db, proto] of cases) {
      test(`regionToString(enum) → ${db}`, () => {
        expect(regionToString(proto)).toBe(db);
      });
    }

    test("validateRegions accepts all Railway DB codes", () => {
      expect(validateRegions([...RAILWAY_REGIONS])).toEqual([]);
    });

    test("round-trip through proto preserves Railway DB codes", () => {
      const input = [...RAILWAY_REGIONS];
      const roundTripped = regionsToStrings(stringsToRegions(input));
      expect(roundTripped.sort()).toEqual([...input].sort());
      expect(validateRegions(roundTripped)).toEqual([]);
    });

    test("suffix-less Railway codes are not recognized", () => {
      expect(stringToRegion("railway_us-east4")).toBe(Region.UNSPECIFIED);
      expect(stringToRegion("railway_europe-west4")).toBe(Region.UNSPECIFIED);
      expect(stringToRegion("railway_asia-southeast1")).toBe(
        Region.UNSPECIFIED,
      );
    });
  });

  describe("GCP regions", () => {
    const cases: Array<[string, Region]> = [
      ["gcp_africa-south1", Region.GCP_AFRICA_SOUTH1],
      ["gcp_asia-east2", Region.GCP_ASIA_EAST2],
      ["gcp_asia-northeast3", Region.GCP_ASIA_NORTHEAST3],
      ["gcp_asia-south1", Region.GCP_ASIA_SOUTH1],
      ["gcp_australia-southeast1", Region.GCP_AUSTRALIA_SOUTHEAST1],
      ["gcp_europe-north2", Region.GCP_EUROPE_NORTH2],
      ["gcp_europe-west4", Region.GCP_EUROPE_WEST4],
      ["gcp_europe-west6", Region.GCP_EUROPE_WEST6],
      ["gcp_europe-west9", Region.GCP_EUROPE_WEST9],
      ["gcp_me-central1", Region.GCP_ME_CENTRAL1],
      ["gcp_me-west1", Region.GCP_ME_WEST1],
      ["gcp_northamerica-northeast2", Region.GCP_NORTHAMERICA_NORTHEAST2],
      ["gcp_southamerica-east1", Region.GCP_SOUTHAMERICA_EAST1],
      ["gcp_us-central1", Region.GCP_US_CENTRAL1],
      ["gcp_us-south1", Region.GCP_US_SOUTH1],
      ["gcp_us-west2", Region.GCP_US_WEST2],
    ];

    for (const [db, proto] of cases) {
      test(`stringToRegion(${db}) → enum`, () => {
        expect(stringToRegion(db)).toBe(proto);
      });
    }

    for (const [db, proto] of cases) {
      test(`regionToString(enum) → ${db}`, () => {
        expect(regionToString(proto)).toBe(db);
      });
    }

    test("validateRegions accepts all GCP DB codes", () => {
      expect(validateRegions([...GCP_REGIONS])).toEqual([]);
    });

    test("round-trip through proto preserves GCP DB codes", () => {
      const input = [...GCP_REGIONS];
      const roundTripped = regionsToStrings(stringsToRegions(input));
      expect(roundTripped.sort()).toEqual([...input].sort());
      expect(validateRegions(roundTripped)).toEqual([]);
    });
  });

  test("regionToString output is a valid AVAILABLE_REGIONS code for every mapped enum", () => {
    const available = new Set<string>(AVAILABLE_REGIONS);
    const enums: Region[] = [
      Region.RAILWAY_US_WEST2,
      Region.RAILWAY_US_EAST4,
      Region.RAILWAY_EUROPE_WEST4,
      Region.RAILWAY_ASIA_SOUTHEAST1,
      Region.GCP_AFRICA_SOUTH1,
      Region.GCP_ASIA_EAST2,
      Region.GCP_ASIA_NORTHEAST3,
      Region.GCP_ASIA_SOUTH1,
      Region.GCP_AUSTRALIA_SOUTHEAST1,
      Region.GCP_EUROPE_NORTH2,
      Region.GCP_EUROPE_WEST4,
      Region.GCP_EUROPE_WEST6,
      Region.GCP_EUROPE_WEST9,
      Region.GCP_ME_CENTRAL1,
      Region.GCP_ME_WEST1,
      Region.GCP_NORTHAMERICA_NORTHEAST2,
      Region.GCP_SOUTHAMERICA_EAST1,
      Region.GCP_US_CENTRAL1,
      Region.GCP_US_SOUTH1,
      Region.GCP_US_WEST2,
    ];
    for (const r of enums) {
      expect(available.has(regionToString(r))).toBe(true);
    }
  });
});
