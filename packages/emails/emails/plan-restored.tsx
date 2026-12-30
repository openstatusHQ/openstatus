/** @jsxRuntime automatic @jsxImportSource react */

import { Actions } from "./_components/actions";
import { Callout } from "./_components/callout";
import { Footer } from "./_components/footer";
import { plural } from "./_components/format";
import { Heading, Mono } from "./_components/heading";
import { KeyValue, type KeyValueRow } from "./_components/key-value";
import { Layout } from "./_components/layout";
import { Signature } from "./_components/signature";
import { BILLING_FOOTER_REASON } from "./plan-downgraded";

export interface PlanRestoredProps {
  workspaceSlug: string;
  plan: string;
  monitorsResumed: number;
  customDomains: string[];
  sso: boolean;
  /** Plain sentences on what still needs the owner, empty when nothing does. */
  leftToDo: string[];
}

export function planRestoredSubject(props: PlanRestoredProps): string {
  return props.leftToDo.length > 0
    ? "Welcome back — your workspace is restored, with something left to do"
    : "Welcome back — your workspace is restored";
}

const PlanRestoredEmail = (props: PlanRestoredProps) => {
  const rows: KeyValueRow[] = [{ label: "Plan", value: props.plan }];
  if (props.monitorsResumed > 0) {
    rows.push({
      label: "Monitors resumed",
      value: plural(props.monitorsResumed, "monitor"),
    });
  }
  if (props.customDomains.length > 0) {
    rows.push({
      label: `Custom domain${props.customDomains.length === 1 ? "" : "s"} reconnecting`,
      value: props.customDomains.join(", "),
      mono: true,
    });
  }
  if (props.sso) rows.push({ label: "SAML SSO", value: "On" });
  return (
    <Layout
      preview="What we switched back on for you."
      pill={{ tone: "success", label: "Restored" }}
      footer={<Footer reason={BILLING_FOOTER_REASON} />}
    >
      <Heading
        title={
          <>
            <Mono>{props.workspaceSlug}</Mono> is back
          </>
        }
      >
        You subscribed in time, so nothing was deleted and we switched back on
        what was paused when your last plan ended.
      </Heading>
      {props.leftToDo.length > 0 ? (
        <Callout title="Left for you to do">{props.leftToDo.join(" ")}</Callout>
      ) : null}
      <KeyValue rows={rows} />
      <Actions
        primary={{
          label: "Open dashboard",
          href: "https://app.openstatus.dev",
        }}
      />
      <Signature />
    </Layout>
  );
};

PlanRestoredEmail.PreviewProps = {
  workspaceSlug: "acme-dev",
  plan: "starter",
  monitorsResumed: 11,
  customDomains: ["status.acme.dev"],
  sso: false,
  leftToDo: ["3 monitors stay paused, as the plan does not hold more."],
} satisfies PlanRestoredProps;

export default PlanRestoredEmail;
