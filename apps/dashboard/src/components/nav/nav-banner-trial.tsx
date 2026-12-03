"use client";

import { SidebarMenu } from "@openstatus/ui/components/ui/sidebar";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  SidebarBanner,
  SidebarBannerHeader,
  SidebarBannerItem,
  SidebarNavButton,
} from "@/components/content/nav/sidebar-nav";
import { formatTrialTimeLeft } from "@/lib/trial";
import { useTRPC } from "@/lib/trpc/client";

export function NavBannerTrial({
  workspaceSlug,
  trialEndsAt,
  handleClose,
}: {
  workspaceSlug: string;
  trialEndsAt: Date;
  handleClose: () => void;
}) {
  const trpc = useTRPC();
  const paymentMethodSetupMutation = useMutation(
    trpc.stripeRouter.getPaymentMethodSetupSession.mutationOptions({
      onSuccess: (url) => {
        if (url) window.location.assign(url);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  return (
    <SidebarBanner>
      <SidebarBannerHeader
        onClose={handleClose}
        closeLabel="Dismiss trial banner"
      >
        Trial ends in {formatTrialTimeLeft(trialEndsAt)}
      </SidebarBannerHeader>
      <SidebarMenu>
        <SidebarBannerItem look="text">
          Add a payment method to keep Starter. Without one, the workspace moves
          to the free plan.
        </SidebarBannerItem>
        <SidebarBannerItem look="action">
          <SidebarNavButton
            look="cta"
            data-active="true"
            disabled={paymentMethodSetupMutation.isPending}
            onClick={() =>
              paymentMethodSetupMutation.mutate({
                workspaceSlug,
                successUrl: `${window.location.origin}/settings/billing?setup=true`,
                cancelUrl: `${window.location.origin}/settings/billing`,
              })
            }
          >
            Add payment method
          </SidebarNavButton>
        </SidebarBannerItem>
      </SidebarMenu>
    </SidebarBanner>
  );
}
