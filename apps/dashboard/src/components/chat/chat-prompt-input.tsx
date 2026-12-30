import { Enter, Stop, Close } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { InputGroup } from "@openstatus/ui/components/ui/input-group";
import { Spinner } from "@openstatus/ui/components/ui/spinner";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useState,
} from "react";

import {
  ChatComposer,
  ChatComposerActions,
  ChatComposerTextarea,
} from "@/components/content/chat/chat";
import { FormRoot } from "@/components/content/form/layout";

type ChatStatus = "submitted" | "streaming" | "ready" | "error";

type Props = {
  onSubmit: (text: string) => void;
  onStop?: () => void;
  status?: ChatStatus;
};

export function ChatPromptInput({ onSubmit, onStop, status }: Props) {
  const [value, setValue] = useState("");
  const isGenerating = status === "submitted" || status === "streaming";

  const submit = useCallback(() => {
    const text = value.trim();
    if (!text || isGenerating) return;
    onSubmit(text);
    setValue("");
  }, [value, isGenerating, onSubmit]);

  const handleSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      submit();
    },
    [submit],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // IMEs (CJK input) finalize a candidate with Enter; don't submit mid-composition.
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    },
    [submit],
  );

  const handleClick = useCallback(() => {
    if (isGenerating && onStop) {
      onStop();
    }
  }, [isGenerating, onStop]);

  return (
    <ChatComposer>
      <FormRoot layout="none" onSubmit={handleSubmit}>
        <InputGroup>
          <ChatComposerTextarea
            placeholder="Ask openstatus…"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <ChatComposerActions>
            <Button
              type={isGenerating && onStop ? "button" : "submit"}
              size="icon-sm"
              onClick={handleClick}
              disabled={!isGenerating && !value.trim()}
              aria-label={isGenerating ? "Stop" : "Send"}
            >
              {status === "submitted" ? (
                <Spinner />
              ) : status === "streaming" ? (
                <Stop />
              ) : status === "error" ? (
                <Close />
              ) : (
                <Enter />
              )}
            </Button>
          </ChatComposerActions>
        </InputGroup>
      </FormRoot>
      <Text as="p" size="xs" tone="muted" align="center">
        Powered by Claude. AI responses may contain errors, double-check
        results.
      </Text>
    </ChatComposer>
  );
}
