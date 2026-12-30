import { TabsTrigger } from "@openstatus/ui/components/ui/tabs";

import {
  TabsStack,
  TabsStackContent,
  TabsStackList,
} from "@/components/common/tabs-stack";

const CLIENTS = ["Claude Code", "Claude.ai / Desktop", "Cursor", "opencode"];

export function TabsStackFixture() {
  return (
    <TabsStack defaultValue={CLIENTS[0]}>
      <TabsStackList>
        {CLIENTS.map((client) => (
          <TabsTrigger key={client} value={client}>
            {client}
          </TabsTrigger>
        ))}
      </TabsStackList>
      {CLIENTS.map((client) => (
        <TabsStackContent key={client} value={client}>
          {client}
        </TabsStackContent>
      ))}
    </TabsStack>
  );
}
