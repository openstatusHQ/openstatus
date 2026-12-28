import { describe, expect, test } from "vitest";

import { makeApiKeyCtx } from "../../../test/helpers";
import { ValidationError } from "../../errors";
import type { Workspace } from "../../types";
import { createPageSubscriber, updatePageSubscriberChannel } from "../index.ts";

// The URL check runs before any database access, so a bare workspace is enough.
const ctx = makeApiKeyCtx({ id: 1 } as Workspace, {
  keyId: "k",
  scopes: ["subscribers:write"],
});

describe("page subscriber webhook URL check", () => {
  test("createPageSubscriber rejects a private URL with a ValidationError", async () => {
    const promise = createPageSubscriber({
      ctx,
      input: {
        pageId: 1,
        channelType: "webhook",
        webhookUrl: "http://10.0.0.5/hooks/status",
      },
    });
    await expect(promise).rejects.toBeInstanceOf(ValidationError);
    await expect(promise).rejects.toThrow(
      "URL targets a private or internal address, which is not allowed.",
    );
  });

  test("updatePageSubscriberChannel rejects a private URL with a ValidationError", async () => {
    const promise = updatePageSubscriberChannel({
      ctx,
      input: {
        subscriberId: 1,
        pageId: 1,
        webhookUrl: "http://127.0.0.1/hook",
      },
    });
    await expect(promise).rejects.toBeInstanceOf(ValidationError);
    await expect(promise).rejects.toThrow("not allowed");
  });
});
