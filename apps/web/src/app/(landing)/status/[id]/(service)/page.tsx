import { HISTORY_DAYS } from "@/app/(landing)/status/query-inputs";
import { PopularStatus } from "@/app/(landing)/status/sections";
import {
  AgentHint,
  StatusCallout,
  StatusCalloutDescription,
  StatusCalloutLink,
  StatusCalloutTitle,
  StatusPage,
} from "@/components/content/status/directory";
import { ButtonLink } from "@/content/mdx-components/button-link";
import { statusMcpPrompt } from "@/lib/mcp/status-prompt";
import { APP_URL } from "@/lib/metadata/shared-metadata";

import { ServiceDetail } from "./client";

export default async function Page(args: { params: Promise<{ id: string }> }) {
  // The layout has already answered an unknown or aliased id.
  const { id } = await args.params;

  return (
    <StatusPage>
      <ServiceDetail slug={id} days={HISTORY_DAYS} />
      <PopularStatus
        id="related"
        title="People also check"
        aside={null}
        exclude={{ service: id }}
        limit={8}
      />

      <AgentHint
        markdownPath={`/status/${id}.md`}
        prompt={statusMcpPrompt({ service: id })}
      />

      <StatusCallout>
        <StatusCalloutTitle>Looking for a status page?</StatusCalloutTitle>
        <StatusCalloutDescription>
          Every service needs a status page. Run yours with openstatus — see
          what a{" "}
          <StatusCalloutLink href="/status-page">
            hosted status page
          </StatusCalloutLink>{" "}
          includes.
        </StatusCalloutDescription>
        <ButtonLink href={`${APP_URL}?ref=status-service-bottom`}>
          Create your status page
        </ButtonLink>
      </StatusCallout>
    </StatusPage>
  );
}
