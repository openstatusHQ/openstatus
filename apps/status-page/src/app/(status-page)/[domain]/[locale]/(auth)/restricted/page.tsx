"use client";

import { Restricted } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { notFound, useParams } from "next/navigation";

import { AuthNotice } from "../../../../../../components/content/layout/page-shell";
import { useTRPC } from "../../../../../../lib/trpc/client";

export default function RestrictedPage() {
  const { domain } = useParams<{ domain: string }>();
  const t = useExtracted();
  const trpc = useTRPC();
  const { data: page } = useQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  if (page && page.accessType !== "ip-restriction") {
    return notFound();
  }

  return (
    <AuthNotice>
      <Icon icon={Restricted} size="12" tone="muted" />
      <Text as="h1" size="2xl" weight="semibold">
        {t("Access Restricted")}
      </Text>
      <Text as="p" tone="muted">
        {t(
          "This status page is only accessible from specific IPv4 networks. Reach out to your network administrator to get access.",
        )}
      </Text>
    </AuthNotice>
  );
}
