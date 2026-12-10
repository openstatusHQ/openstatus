import {
  type Region,
  monitorRegionSchema,
} from "@openstatus/db/src/schema/constants";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CHECKER_REQUEST_TIMEOUT_MS,
  TargetUnreachableError,
  getWebCheckerTarget,
  isTimeoutError,
} from "@/lib/checker/utils";

import { TCPResponse, tcpPayload } from "./schema";

export const runtime = "edge";
export const preferredRegion = "auto";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export function GET() {
  return NextResponse.json({ success: true });
}

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const _valid = tcpPayload
      .pick({ url: true })
      .extend(z.object({ region: monitorRegionSchema.prefault("ams") }).shape)
      .safeParse(json);

    if (!_valid.success) {
      return NextResponse.json({ success: false }, { status: 400 });
    }

    const { url, region } = _valid.data;

    const res = await checkTCP(url, region);

    return NextResponse.json(res);
  } catch (e) {
    // Unreachable/timeout targets are expected; only real bugs should reach Sentry.
    if (!(e instanceof TargetUnreachableError)) {
      console.error(e);
    }
    return NextResponse.json({ success: false }, { status: 400 });
  }
}
async function checkTCP(url: string, region: Region) {
  const { endpoint, regionHeader } = getWebCheckerTarget(region, "tcp");
  let res: Response;
  try {
    res = await fetch(endpoint, {
      headers: {
        Authorization: `Basic ${process.env.CRON_SECRET}`,
        "Content-Type": "application/json",
        ...regionHeader,
      },
      method: "POST",
      body: JSON.stringify({
        uri: url,
      }),
      next: { revalidate: 0 },
      signal: AbortSignal.timeout(CHECKER_REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    if (isTimeoutError(e)) {
      throw new TargetUnreachableError("checker request timed out");
    }
    throw e;
  }

  const json = await res.json();

  const data = TCPResponse.safeParse(json);

  // A timeout / unreachable target is an expected outcome, not a bug — throw so
  // the caller returns 400, but the catch keeps it out of Sentry. A parse miss
  // here may also be checker schema drift, so warn so it stays observable.
  if (!data.success) {
    console.warn("Unexpected TCP checker response shape:", json);
    throw new TargetUnreachableError(data.error.message);
  }

  return data.data;
}
