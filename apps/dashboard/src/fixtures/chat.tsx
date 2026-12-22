"use client";

import { Enter } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { InputGroup } from "@openstatus/ui/components/ui/input-group";

import {
  ChatBanner,
  ChatBody,
  ChatComposer,
  ChatComposerActions,
  ChatComposerTextarea,
  ChatLayout,
  ChatThread,
} from "@/components/content/chat/chat";
import {
  AppPage,
  AppShell,
  AppShellCard,
} from "@/components/content/layout/app-page";
import { AppPanelProvider } from "@/components/content/layout/app-panel";

/** The thread scrolls; the banner and the composer stay below it. */
export function ChatFixture() {
  return (
    <AppShell>
      <AppPanelProvider>
        <AppShellCard>
          <AppPage>
            <ChatLayout>
              <ChatBody>
                <ChatThread>
                  {Array.from({ length: 40 }, (_, i) => (
                    <Text as="p" key={i}>
                      Message {i + 1}
                    </Text>
                  ))}
                </ChatThread>
              </ChatBody>
              <ChatBanner>
                The assistant encountered an error. Try again.
              </ChatBanner>
              <ChatComposer>
                <InputGroup>
                  <ChatComposerTextarea placeholder="Ask openstatus…" />
                  <ChatComposerActions>
                    <Button size="icon-sm" aria-label="Send">
                      <Enter />
                    </Button>
                  </ChatComposerActions>
                </InputGroup>
              </ChatComposer>
            </ChatLayout>
          </AppPage>
        </AppShellCard>
      </AppPanelProvider>
    </AppShell>
  );
}
