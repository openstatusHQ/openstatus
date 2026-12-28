/** @jsxRuntime automatic @jsxImportSource react */

import { Actions } from "./_components/actions";
import { Callout } from "./_components/callout";
import { Footer } from "./_components/footer";
import { formatLongDay, formatShortDay } from "./_components/format";
import { Heading, Mono } from "./_components/heading";
import { KeyValue } from "./_components/key-value";
import { Layout } from "./_components/layout";
import {
  type PlanLoss,
  pausedRows,
  trimmedRows,
} from "./_components/plan-loss";
import { Signature } from "./_components/signature";

export type PlanDowngradedReason =
  | "subscription_deleted"
  | "trial_ended"
  | "trial_cancelled";

export interface PlanDowngradedProps {
  workspaceSlug: string;
  /** Plan the workspace was on, e.g. "team". */
  previousPlan: string;
  loss: PlanLoss;
  /** Until then a new subscription restores everything; after it, data is deleted. */
  trimAt: Date;
  /** Defaults to `subscription_deleted`. */
  reason?: PlanDowngradedReason;
}

function isTrial(props: PlanDowngradedProps) {
  return props.reason === "trial_ended" || props.reason === "trial_cancelled";
}

export const BILLING_URL = "https://app.openstatus.dev/settings/billing";
export const BILLING_FOOTER_REASON =
  "Sent to workspace owners and the billing contact.";

export function planDowngradedSubject(props: PlanDowngradedProps): string {
  const pages = props.loss.pagesDeleted.length;
  const lead = isTrial(props)
    ? "Your trial ended"
    : "Your workspace is on the free plan";
  return pages > 0
    ? `${lead} — ${pages} status page${pages === 1 ? " gets" : "s get"} deleted on ${formatShortDay(props.trimAt)}`
    : `${lead} — here is what changed`;
}

const PlanDowngradedEmail = (props: PlanDowngradedProps) => {
  const { loss } = props;
  const toDelete = trimmedRows(loss, props.trimAt);
  const trial = isTrial(props);
  const intro =
    props.reason === "trial_ended"
      ? `Your ${props.previousPlan} trial ended without a payment method`
      : props.reason === "trial_cancelled"
        ? `You cancelled your ${props.previousPlan} trial`
        : `Your ${props.previousPlan} subscription ended`;
  return (
    <Layout
      preview={`Nothing is deleted yet. ${
        trial ? "Upgrade" : "Re-subscribe"
      } by ${formatShortDay(props.trimAt)} to get everything back.`}
      pill={{ tone: "neutral", label: trial ? "Trial" : "Account change" }}
      footer={<Footer reason={BILLING_FOOTER_REASON} />}
    >
      <Heading
        title={
          <>
            <Mono>{props.workspaceSlug}</Mono> is back on the free plan
          </>
        }
      >
        {intro}, so the paid features are switched off. Nothing has been deleted
        yet.
      </Heading>
      <Callout title={`You have until ${formatLongDay(props.trimAt)}`}>
        {trial ? "Upgrade" : "Re-subscribe"} before then and we switch your
        monitors, custom domain and SSO back on, as far as the new plan includes
        them.
        {toDelete.length > 0
          ? " After that the workspace is trimmed to what the free plan holds, and what is deleted cannot be restored."
          : " After that you switch them back on yourself."}
      </Callout>
      <KeyValue
        rows={[
          {
            label: "Plan",
            value: `${props.previousPlan}${trial ? " trial" : ""} → free`,
          },
          ...pausedRows(loss, true),
          ...toDelete,
        ]}
      />
      <Actions
        primary={{
          label: trial ? "Upgrade" : "Re-subscribe",
          href: BILLING_URL,
        }}
        secondary={{
          label: "Compare plans",
          href: "https://www.openstatus.dev/pricing",
        }}
      />
      <Signature />
    </Layout>
  );
};

PlanDowngradedEmail.PreviewProps = {
  workspaceSlug: "acme-dev",
  previousPlan: "team",
  trimAt: new Date("2026-10-09T00:00:00Z"),
  loss: {
    monitorsDeactivated: 11,
    pagesDeleted: ["Acme API", "Acme EU"],
    keptPageTitle: "Acme",
    notificationsDeleted: 3,
    invitationsDeleted: 1,
    membersRemoved: 4,
    customDomains: ["status.acme.dev"],
    sso: true,
  },
} satisfies PlanDowngradedProps;

export default PlanDowngradedEmail;
