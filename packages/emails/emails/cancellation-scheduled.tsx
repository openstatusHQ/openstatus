/** @jsxRuntime automatic @jsxImportSource react */

import { Body, Head, Html, Preview } from "react-email";

import { formatDay } from "./_components/format";
import { BILLING_URL } from "./plan-downgraded";

export interface CancellationScheduledProps {
  plan: string;
  endsAt: Date;
  /** Switched off at `endsAt`, e.g. "11 monitors get paused". */
  paused: string[];
  /** Gone for good at `trimAt`, e.g. "2 status pages get deleted". */
  trimmed: string[];
  trimAt: Date;
}

export const CANCELLATION_SCHEDULED_SUBJECT = "Your openstatus cancellation";

const Lines = ({ lines }: { lines: string[] }) => (
  <>
    {lines.map((line) => (
      <span key={line}>
        – {line}
        <br />
      </span>
    ))}
    <br />
  </>
);

const CancellationScheduledEmail = ({
  plan,
  endsAt,
  paused,
  trimmed,
  trimAt,
}: CancellationScheduledProps) => {
  return (
    <Html>
      <Head>
        <title>{CANCELLATION_SCHEDULED_SUBJECT}</title>
      </Head>
      <Preview>
        Your plan runs until {formatDay(endsAt)}. One question if you have a
        minute.
      </Preview>
      <Body>
        Hey 👋
        <br />
        <br />I saw you cancelled your {plan} plan. It keeps running until{" "}
        {formatDay(endsAt)}, nothing changes before then.
        <br />
        <br />
        {paused.length > 0 ? (
          <>
            On that day the workspace moves to the free plan, which means:
            <br />
            <Lines lines={paused} />
          </>
        ) : null}
        {trimmed.length > 0 ? (
          <>
            Nothing is deleted right away. If you are not back by{" "}
            {formatDay(trimAt)}, this follows:
            <br />
            <Lines lines={trimmed} />
          </>
        ) : null}
        Changed your mind? You can{" "}
        <a href={BILLING_URL}>resume the subscription</a> any time before it
        ends, or subscribe again by {formatDay(trimAt)} and everything your new
        plan includes comes back.
        <br />
        <br />
        One question, if you have a minute: what made you cancel? Hit reply — I
        read every response, and it is the most useful thing you can tell us.
        <br />
        <br />
        Thibault Le Ouay Ducasse, co-founder of openstatus
        <br />
      </Body>
    </Html>
  );
};

CancellationScheduledEmail.PreviewProps = {
  plan: "team",
  endsAt: new Date("2026-09-25T00:00:00Z"),
  paused: ["11 monitors get paused"],
  trimmed: ["1 status page gets deleted (Acme API)", "4 members lose access"],
  trimAt: new Date("2026-10-09T00:00:00Z"),
} satisfies CancellationScheduledProps;

export default CancellationScheduledEmail;
