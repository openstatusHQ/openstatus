"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { useRouter } from "next/navigation";

import { useChatSessionContext } from "@/components/chat/chat-session-context";
import {
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyCopy } from "@/components/content/detail/property-list";
import { AppPanel } from "@/components/content/layout/app-panel";
import {
  SidebarPanelEmpty,
  SidebarPanelFooterButton,
  SidebarPanelList,
  SidebarPanelListAction,
  SidebarPanelListButton,
  SidebarPanelListItem,
} from "@/components/content/nav/sidebar-panel";
import { QuickActions } from "@/components/dropdowns/quick-actions";
import { useHydrated } from "@/hooks/use-hydrated";
import { usePageShortcut } from "@/hooks/use-page-shortcut";
import { useTRPC } from "@/lib/trpc/client";

export function Sidebar() {
  const router = useRouter();
  const { sessionId: activeId } = useChatSessionContext();

  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: sessions } = useQuery(trpc.chatSession.list.queryOptions());
  const { data: activeSession } = useQuery(
    trpc.chatSession.get.queryOptions(
      activeId !== undefined ? { sessionId: activeId } : skipToken,
    ),
  );

  const deleteMutation = useMutation(
    trpc.chatSession.delete.mutationOptions({
      onSuccess: (_, variables) => {
        queryClient.invalidateQueries({
          queryKey: trpc.chatSession.list.queryKey(),
        });
        if (variables.sessionId === activeId) router.push("/chat");
      },
    }),
  );

  // the page below loads the session after this layout streamed: client only
  const hydrated = useHydrated();
  const newChatShortcut = usePageShortcut("c");
  const recent = sessions ?? [];

  return (
    <AppPanel
      view="chat"
      title="Conversations"
      footer={
        <SidebarPanelFooterButton
          onClick={() => router.push("/chat")}
          {...newChatShortcut}
        >
          <Text>New chat</Text>
          <Kbd aria-hidden>C</Kbd>
        </SidebarPanelFooterButton>
      }
    >
      <PropertiesPanel>
        {hydrated && activeSession ? (
          <PropertySection label="Details">
            <PropertyItem label="Title">
              <PropertyCopy>{activeSession.title}</PropertyCopy>
            </PropertyItem>
            <PropertyItem label="Created">
              <PropertyCopy>
                {formatDistanceToNow(activeSession.createdAt, {
                  addSuffix: true,
                })}
              </PropertyCopy>
            </PropertyItem>
            <PropertyItem label="Last update">
              <PropertyCopy>
                {formatDistanceToNow(activeSession.updatedAt, {
                  addSuffix: true,
                })}
              </PropertyCopy>
            </PropertyItem>
          </PropertySection>
        ) : null}
        <PropertySection
          label="Recent"
          count={recent.length}
          summary={recent.length}
          muted={recent.length === 0}
        >
          {recent.length === 0 ? (
            <SidebarPanelEmpty>None</SidebarPanelEmpty>
          ) : (
            <SidebarPanelList>
              {recent.map((s) => (
                <SidebarPanelListItem key={s.id}>
                  <SidebarPanelListButton
                    href={`/chat/${s.id}`}
                    active={s.id === activeId}
                  >
                    <Text grow truncate>
                      {s.title}
                    </Text>
                    <Text
                      tone="muted"
                      font="mono"
                      size="xs"
                      push
                      shrink={false}
                    >
                      {formatDistanceToNow(s.updatedAt, { addSuffix: true })}
                    </Text>
                  </SidebarPanelListButton>
                  <QuickActions
                    actions={[]}
                    deleteAction={{
                      submitAction: async () => {
                        await deleteMutation.mutateAsync({ sessionId: s.id });
                      },
                    }}
                    side="right"
                    align="start"
                  >
                    <SidebarPanelListAction />
                  </QuickActions>
                </SidebarPanelListItem>
              ))}
            </SidebarPanelList>
          )}
        </PropertySection>
      </PropertiesPanel>
    </AppPanel>
  );
}
