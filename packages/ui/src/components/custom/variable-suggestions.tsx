"use client";

import { Input } from "@openstatus/ui/components/ui/input";
import { Popover, PopoverAnchor } from "@openstatus/ui/components/ui/popover";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { getCaretCoordinates } from "@openstatus/ui/lib/caret-coordinates";
import { useComposedRefs } from "@openstatus/ui/lib/compose-refs";
import {
  applySuggestion,
  DEFAULT_CLOSING,
  DEFAULT_TRIGGER,
  filterSuggestions,
  findOpenToken,
  type OpenToken,
  type VariableSuggestion,
} from "@openstatus/ui/lib/variable-suggestions";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as React from "react";

export type { VariableSuggestion };

type Field = HTMLInputElement | HTMLTextAreaElement;

export type VariableSuggestionsProps = {
  /** Every key the field can suggest, in display order. */
  suggestions: readonly VariableSuggestion[];
  /** Shows a loading row instead of the empty state while the keys arrive. */
  loading?: boolean;
  /** Opens the list. Defaults to `{{`. */
  trigger?: string;
  /** Appended after an accepted key. Defaults to `}}`. */
  closing?: string;
  /** Shown when no key matches. */
  emptyMessage?: React.ReactNode;
  /** Shown under an empty list, e.g. a link to create a key. */
  emptyFooter?: React.ReactNode;
  /** Accessible name of the list. */
  listLabel?: string;
};

function sameToken(a: OpenToken | null, b: OpenToken | null) {
  return a?.start === b?.start && a?.query === b?.query;
}

// Set through the prototype so React's value tracker sees a real change.
function setNativeValue(element: Field, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(element),
    "value",
  )?.set;
  setter?.call(element, value);
}

type FieldHandlers<E extends Field> = {
  onChange?: React.ChangeEventHandler<E>;
  onSelect?: React.ReactEventHandler<E>;
  onKeyDown?: React.KeyboardEventHandler<E>;
  onBlur?: React.FocusEventHandler<E>;
  onCompositionStart?: React.CompositionEventHandler<E>;
  onCompositionEnd?: React.CompositionEventHandler<E>;
  disabled?: boolean;
  readOnly?: boolean;
};

function useVariableSuggestions<E extends Field>(
  {
    suggestions,
    trigger = DEFAULT_TRIGGER,
    closing = DEFAULT_CLOSING,
  }: VariableSuggestionsProps,
  handlers: FieldHandlers<E>,
) {
  const fieldRef = React.useRef<E>(null);
  const caretRef = React.useRef<{ top: number; left: number; height: number }>(
    null,
  );
  const composingRef = React.useRef(false);
  const [token, setToken] = React.useState<OpenToken | null>(null);
  const [dismissed, setDismissed] = React.useState<number | null>(null);
  const [active, setActive] = React.useState(0);
  const listId = React.useId();

  const matches = token ? filterSuggestions(suggestions, token.query) : [];
  const open =
    token !== null &&
    dismissed !== token.start &&
    !handlers.disabled &&
    !handlers.readOnly;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const optionId = (index: number) => `${listId}-option-${index}`;
  const activeId = open && matches.length ? optionId(activeIndex) : null;

  function sync(element: E) {
    const caret = element.selectionStart;
    const next =
      caret === null || caret !== element.selectionEnd
        ? null
        : findOpenToken(element.value, caret, trigger);
    if (next && next.start !== token?.start) {
      caretRef.current = getCaretCoordinates(element, next.start);
    }
    if (next?.query !== token?.query) setActive(0);
    if (!sameToken(next, token)) setToken(next);
  }

  function accept(key: string) {
    const element = fieldRef.current;
    const caret = element?.selectionStart;
    if (!element || !token || caret == null) return;
    const edit = applySuggestion(
      element.value,
      token,
      caret,
      key,
      trigger,
      closing,
    );
    element.setSelectionRange(edit.from, edit.to);
    // insertText keeps the edit on the native undo stack; deprecated, but has no replacement yet
    const inserted =
      typeof document.execCommand === "function" &&
      document.execCommand("insertText", false, edit.insert);
    if (!inserted || element.value !== edit.value) {
      setNativeValue(element, edit.value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
    element.setSelectionRange(edit.caret, edit.caret);
    setToken(null);
  }

  const virtualRef = React.useRef({
    // floating-ui listens to this element's scroll parents to reposition
    get contextElement() {
      return fieldRef.current ?? undefined;
    },
    getBoundingClientRect: () => {
      const element = fieldRef.current;
      if (!element) return new DOMRect();
      const rect = element.getBoundingClientRect();
      const caret = caretRef.current ?? { top: 0, left: 0, height: 0 };
      const left = Math.min(
        Math.max(rect.left + caret.left - element.scrollLeft, rect.left),
        rect.right,
      );
      // an input scrolls sideways and has one line: open under the whole field
      if (element.nodeName === "INPUT") {
        return new DOMRect(left, rect.top, 0, rect.height);
      }
      const top = Math.min(
        Math.max(rect.top + caret.top - element.scrollTop, rect.top),
        rect.bottom - caret.height,
      );
      return new DOMRect(left, top, 0, caret.height);
    },
  });

  const fieldProps = {
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": open,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": activeId ?? undefined,
    onChange: (event: React.ChangeEvent<E>) => {
      handlers.onChange?.(event);
      setDismissed(null);
      sync(event.currentTarget);
    },
    onSelect: (event: React.SyntheticEvent<E>) => {
      handlers.onSelect?.(event);
      sync(event.currentTarget);
    },
    onBlur: (event: React.FocusEvent<E>) => {
      handlers.onBlur?.(event);
      setToken(null);
    },
    onCompositionStart: (event: React.CompositionEvent<E>) => {
      composingRef.current = true;
      handlers.onCompositionStart?.(event);
    },
    onCompositionEnd: (event: React.CompositionEvent<E>) => {
      composingRef.current = false;
      handlers.onCompositionEnd?.(event);
    },
    onKeyDown: (event: React.KeyboardEvent<E>) => {
      handlers.onKeyDown?.(event);
      if (
        event.defaultPrevented ||
        !open ||
        composingRef.current ||
        event.nativeEvent.isComposing
      ) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(token.start);
        return;
      }
      if (!matches.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((activeIndex + step + matches.length) % matches.length);
      } else if (
        (event.key === "Enter" || event.key === "Tab") &&
        !event.shiftKey
      ) {
        const match = matches[activeIndex];
        if (!match) return;
        event.preventDefault();
        accept(match.key);
      }
    },
  } as const;

  React.useEffect(() => {
    if (activeId) {
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeId]);

  return {
    fieldRef,
    fieldProps,
    list: {
      open,
      listId,
      matches,
      activeIndex,
      optionId,
      virtualRef,
      fieldRef,
      onActive: setActive,
      onAccept: accept,
      onDismiss: () => {
        if (token) setDismissed(token.start);
      },
    },
  };
}

type SuggestionListProps = Pick<
  VariableSuggestionsProps,
  "loading" | "emptyMessage" | "emptyFooter" | "listLabel"
> & {
  open: boolean;
  listId: string;
  matches: VariableSuggestion[];
  activeIndex: number;
  optionId: (index: number) => string;
  virtualRef: React.RefObject<{ getBoundingClientRect: () => DOMRect }>;
  fieldRef: React.RefObject<Field | null>;
  onActive: (index: number) => void;
  onAccept: (key: string) => void;
  onDismiss: () => void;
};

function SuggestionList({
  open,
  listId,
  matches,
  activeIndex,
  optionId,
  virtualRef,
  fieldRef,
  onActive,
  onAccept,
  onDismiss,
  loading,
  emptyMessage = "No variable matches",
  emptyFooter,
  listLabel = "Suggestions",
}: SuggestionListProps) {
  const isField = (target: EventTarget | null) =>
    target instanceof Node && !!fieldRef.current?.contains(target);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
    >
      <PopoverAnchor virtualRef={virtualRef} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          data-slot="variable-suggestions"
          role="presentation"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          updatePositionStrategy="always"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => {
            if (isField(event.target)) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (isField(event.target)) event.preventDefault();
          }}
          // keeps focus, and the caret, in the field
          onMouseDown={(event) => event.preventDefault()}
          className="bg-popover text-popover-foreground z-50 w-72 max-w-(--radix-popover-content-available-width) overflow-hidden rounded-md border shadow-md outline-hidden"
        >
          <div
            id={listId}
            role="listbox"
            aria-label={listLabel}
            data-slot="variable-suggestions-list"
            className="max-h-60 scroll-py-1 overflow-y-auto overscroll-contain p-1 empty:hidden"
          >
            {matches.map((match, index) => (
              <div
                key={match.key}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                data-slot="variable-suggestions-option"
                // mouse only: a tap that changes the item under it can swallow the click on iOS
                onPointerMove={(event) => {
                  if (event.pointerType === "mouse" && index !== activeIndex) {
                    onActive(index);
                  }
                }}
                onClick={() => onAccept(match.key)}
                className="aria-selected:bg-accent aria-selected:text-accent-foreground flex min-h-8 cursor-default touch-manipulation items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none pointer-coarse:min-h-11"
              >
                <span className="min-w-0 truncate font-mono">{match.key}</span>
                {match.detail ? (
                  <span className="text-muted-foreground ml-auto max-w-1/2 shrink-0 truncate font-mono text-xs">
                    {match.detail}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          {matches.length ? null : (
            <div
              data-slot="variable-suggestions-empty"
              className="text-muted-foreground px-3 py-2 text-sm"
            >
              {loading ? "Loading…" : emptyMessage}
            </div>
          )}
          {matches.length || loading || !emptyFooter ? null : (
            <div
              data-slot="variable-suggestions-footer"
              className="text-muted-foreground border-t px-3 py-2 text-sm"
            >
              {emptyFooter}
            </div>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </Popover>
  );
}

function splitProps<P extends VariableSuggestionsProps>(props: P) {
  const {
    suggestions,
    loading,
    trigger,
    closing,
    emptyMessage,
    emptyFooter,
    listLabel,
    ...rest
  } = props;
  return {
    options: { suggestions, loading, trigger, closing },
    display: { loading, emptyMessage, emptyFooter, listLabel },
    rest,
  };
}

/**
 * A text input that lists `suggestions` at the caret once `{{` is typed.
 * Text-like types only: `email` and `number` have no selection API, and
 * `url` refuses a templated value, so pass `inputMode` instead.
 */
export function VariableInput({
  ref,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type"> &
  VariableSuggestionsProps & { type?: "text" | "search" | "tel" }) {
  const { options, display, rest } = splitProps(props);
  const { fieldRef, fieldProps, list } =
    useVariableSuggestions<HTMLInputElement>(options, rest);
  const composedRef = useComposedRefs(ref, fieldRef);
  return (
    <>
      <Input
        autoComplete="off"
        spellCheck={false}
        {...rest}
        {...fieldProps}
        ref={composedRef}
      />
      <SuggestionList {...list} {...display} />
    </>
  );
}

/** The textarea counterpart of `VariableInput`; the list opens at the caret's line. */
export function VariableTextarea({
  ref,
  ...props
}: React.ComponentProps<typeof Textarea> & VariableSuggestionsProps) {
  const { options, display, rest } = splitProps(props);
  const { fieldRef, fieldProps, list } =
    useVariableSuggestions<HTMLTextAreaElement>(options, rest);
  const composedRef = useComposedRefs(ref, fieldRef);
  return (
    <>
      <Textarea
        spellCheck={false}
        {...rest}
        {...fieldProps}
        ref={composedRef}
      />
      <SuggestionList {...list} {...display} />
    </>
  );
}
