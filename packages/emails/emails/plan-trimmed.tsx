/** @jsxRuntime automatic @jsxImportSource react */

import { Actions } from "./_components/actions";
import { Footer } from "./_components/footer";
import { Heading, Mono } from "./_components/heading";
import { KeyValue } from "./_components/key-value";
import { Layout } from "./_components/layout";
import { type TrimLoss, trimmedRows } from "./_components/plan-loss";
import { Signature } from "./_components/signature";
import { BILLING_URL } from "./plan-downgraded";

export interface PlanTrimmedProps {
  workspaceSlug: string;
  /** Plan the workspace was on before the grace period. */
  previousPlan: string;
  loss: TrimLoss;
}

export function planTrimmedSubject(props: PlanTrimmedProps): string {
  return `${props.workspaceSlug} was trimmed to the free plan`;
}

const PlanTrimmedEmail = (props: PlanTrimmedProps) => (
  <Layout
    preview="What was removed and what stays."
    pill={{ tone: "neutral", label: "Account change" }}
    footer={<Footer reason="Sent to workspace owners." />}
  >
    <Heading
      title={
        <>
          <Mono>{props.workspaceSlug}</Mono> was trimmed to the free plan
        </>
      }
    >
      Your {props.previousPlan} plan ended two weeks ago and was not renewed, so
      we removed what the free plan cannot hold. Paused monitors keep their
      history.
    </Heading>
    <KeyValue rows={trimmedRows(props.loss)} />
    <Actions primary={{ label: "Re-subscribe", href: BILLING_URL }} />
    <Signature />
  </Layout>
);

PlanTrimmedEmail.PreviewProps = {
  workspaceSlug: "acme-dev",
  previousPlan: "team",
  loss: {
    pagesDeleted: ["Acme API", "Acme EU"],
    keptPageTitle: "Acme",
    notificationsDeleted: 3,
    invitationsDeleted: 1,
    membersRemoved: 4,
  },
} satisfies PlanTrimmedProps;

export default PlanTrimmedEmail;
