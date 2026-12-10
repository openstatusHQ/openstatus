import { Info } from "@openstatus/icons";
import type { ThemeKey } from "@openstatus/theme-store";
import { Text } from "@openstatus/ui/components/custom/text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import { FormCardGroup } from "@/components/content/form/card";
import { FormSlaPolicyAttach } from "@/components/forms/sla-policy/form-attach";
import { useTRPC } from "@/lib/trpc/client";

import { FormAppearance } from "./form-appearance";
import { FormCustomDomain } from "./form-custom-domain";
import { FormCustomTheme } from "./form-custom-theme";
import { FormDangerZone } from "./form-danger-zone";
import { FormGeneral } from "./form-general";
import { FormLinks } from "./form-links";
import { FormLocale } from "./form-locale";
import { FormPageAccess } from "./form-page-access";
import { FormSubscriptionChannels } from "./form-subscription-channels";
import { FormTimezone } from "./form-timezone";

export function FormStatusPageUpdate() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const trpc = useTRPC();
  const { data: statusPage, refetch } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );
  const queryClient = useQueryClient();
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const updateStatusPageMutation = useMutation(
    trpc.page.updateGeneral.mutationOptions({
      onSuccess: () => {
        refetch();
        // NOTE: invalidate status page list to update name
        queryClient.invalidateQueries({
          queryKey: trpc.page.list.queryKey(),
        });
      },
    }),
  );

  const updatePasswordProtectionMutation = useMutation(
    trpc.page.updatePasswordProtection.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updateCustomDomainMutation = useMutation(
    trpc.page.updateCustomDomain.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updatePageAppearanceMutation = useMutation(
    trpc.page.updateAppearance.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const deleteStatusPageMutation = useMutation(
    trpc.page.delete.mutationOptions({
      onSuccess: () => {
        router.push("/status-pages");
        queryClient.invalidateQueries({
          queryKey: trpc.workspace.usage.queryKey(),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.page.list.queryKey(),
        });
      },
    }),
  );

  const updateCustomThemeMutation = useMutation(
    trpc.page.updateCustomTheme.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updateLinksMutation = useMutation(
    trpc.page.updateLinks.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updateLocalesMutation = useMutation(
    trpc.page.updateLocales.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const updateTimezoneMutation = useMutation(
    trpc.page.updateTimezone.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  const slaEnabled = workspace?.features.includes("sla-policy") ?? false;
  const { data: slaPolicies } = useQuery({
    ...trpc.slaPolicy.list.queryOptions(),
    enabled: slaEnabled,
  });
  const updateSlaPolicyMutation = useMutation(
    trpc.page.updateSlaPolicy.mutationOptions({
      onSuccess: async () => {
        await refetch();
        await queryClient.invalidateQueries({
          queryKey: trpc.page.getUptimeHistory.pathKey(),
        });
      },
    }),
  );

  const updateSubscriptionChannelsMutation = useMutation(
    trpc.page.updateSubscriptionChannels.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

  if (!statusPage || !monitors || !workspace) return null;

  return (
    <FormCardGroup>
      <Note color="info">
        <Info />
        <Text as="p">
          Looking to connect monitors to your status page? Configure them on the{" "}
          <Link href={`/status-pages/${id}/components`}>Components</Link> page.
        </Text>
      </Note>
      <FormGeneral
        defaultValues={{
          title: statusPage.title,
          slug: statusPage.slug,
          description: statusPage.description,
          icon: statusPage.icon ?? undefined,
        }}
        onSubmit={async (values) => {
          await updateStatusPageMutation.mutateAsync({
            id: Number.parseInt(id),
            title: values.title,
            slug: values.slug,
            description: values.description ?? "",
            icon: values.icon ?? "",
          });
        }}
      />
      <FormCustomDomain
        locked={workspace.limits["custom-domain"] === false}
        defaultValues={{
          domain: statusPage.customDomain ?? undefined,
        }}
        onSubmit={async (values) => {
          await updateCustomDomainMutation.mutateAsync({
            id: Number.parseInt(id),
            customDomain: values.domain,
          });
        }}
      />
      <FormLinks
        defaultValues={{
          homepageUrl: statusPage.homepageUrl ?? "",
          contactUrl: statusPage.contactUrl ?? "",
        }}
        onSubmit={async (values) => {
          await updateLinksMutation.mutateAsync({
            id: Number.parseInt(id),
            homepageUrl: values.homepageUrl ?? undefined,
            contactUrl: values.contactUrl ?? undefined,
          });
        }}
      />
      <FormAppearance
        defaultValues={{
          forceTheme: statusPage.forceTheme ?? "system",
          configuration: {
            theme: statusPage.configuration?.theme ?? "default",
          },
        }}
        onSubmit={async (values) => {
          await updatePageAppearanceMutation.mutateAsync({
            id: Number.parseInt(id),
            forceTheme: values.forceTheme,
            // `FormAppearance` keeps its internal `theme` value as a
            // loose `string`; cast to the canonical `ThemeKey` from
            // `@openstatus/theme-store` (same source the service input
            // enum is derived from). Invalid submits are caught by the
            // router's zod parse.
            configuration: {
              theme: values.configuration.theme as ThemeKey,
            },
          });
        }}
      />
      <FormCustomTheme
        locked={workspace.limits["custom-theme"] === false}
        themeKey={statusPage.configuration?.theme ?? "default"}
        defaultValue={statusPage.customTheme}
        onSubmit={async (values) => {
          await updateCustomThemeMutation.mutateAsync({
            id: Number.parseInt(id),
            customTheme: values.customTheme,
          });
        }}
      />
      <FormLocale
        locked={workspace.limits.i18n === false}
        defaultValues={{
          defaultLocale: statusPage.defaultLocale ?? "en",
          locales: statusPage.locales,
        }}
        onSubmit={async (values) => {
          await updateLocalesMutation.mutateAsync({
            id: Number.parseInt(id),
            defaultLocale: values.defaultLocale,
            locales: values.locales,
          });
        }}
      />
      <FormTimezone
        locked={workspace.limits.timezone === false}
        defaultValues={{ defaultTimezone: statusPage.defaultTimezone }}
        onSubmit={async (values) => {
          await updateTimezoneMutation.mutateAsync({
            id: Number.parseInt(id),
            defaultTimezone: values.defaultTimezone,
          });
        }}
      />
      {slaEnabled && slaPolicies ? (
        <FormSlaPolicyAttach
          subject="status page"
          policies={slaPolicies.filter((policy) => policy.type === "page")}
          defaultValue={statusPage.slaPolicyId}
          onSubmit={async (slaPolicyId) => {
            await updateSlaPolicyMutation.mutateAsync({
              id: Number.parseInt(id),
              slaPolicyId,
            });
          }}
        />
      ) : null}
      <FormSubscriptionChannels
        accessType={statusPage.accessType}
        emailLocked={workspace.limits["status-subscribers"] === false}
        defaultValues={{
          subscriptionChannels: statusPage.subscriptionChannels,
        }}
        onSubmit={async (values) => {
          await updateSubscriptionChannelsMutation.mutateAsync({
            id: Number.parseInt(id),
            subscriptionChannels: values.subscriptionChannels,
          });
        }}
      />
      <FormPageAccess
        lockedMap={
          new Map([
            ["public", false],
            ["password", workspace.limits["password-protection"] === false],
            [
              "email-domain",
              workspace.limits["email-domain-protection"] === false,
            ],
            ["ip-restriction", workspace.limits["ip-restriction"] === false],
          ])
        }
        allowIndexLocked={workspace.limits["no-index"] === false}
        defaultValues={{
          accessType: statusPage.accessType,
          password: statusPage.password ?? undefined,
          authEmailDomains: statusPage.authEmailDomains ?? [],
          allowedIpRanges: statusPage.allowedIpRanges ?? [],
          allowIndex: statusPage.allowIndex ?? true,
        }}
        onSubmit={async (values) => {
          await updatePasswordProtectionMutation.mutateAsync({
            id: Number.parseInt(id),
            accessType: values.accessType,
            password: values.password,
            authEmailDomains: values.authEmailDomains,
            allowedIpRanges:
              values.accessType === "ip-restriction"
                ? (values.allowedIpRanges ?? null)
                : null,
            allowIndex: values.allowIndex,
          });
        }}
      />
      <FormDangerZone
        title={statusPage.title}
        onSubmit={async () => {
          await deleteStatusPageMutation.mutateAsync({
            id: Number.parseInt(id),
          });
        }}
      />
    </FormCardGroup>
  );
}
