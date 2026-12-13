import {
  ALL_REGIONS,
  type Region,
  type RegionInfo,
  groupByContinent,
  regionDict,
} from "@openstatus/regions";

export const regions: readonly RegionInfo[] = ALL_REGIONS.map(
  (code) => regionDict[code],
);

export type { Region };

export const groupedRegions: Record<string, Region[]> = Object.fromEntries(
  Object.entries(groupByContinent).map(([continent, list]) => [
    continent,
    list.map((info) => info.code),
  ]),
);
