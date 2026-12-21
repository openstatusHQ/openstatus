// The mirror-div technique of textarea-caret-position: copy the field's box and
// text styles onto a hidden div, then measure a marker at the caret.
const COPIED = [
  "direction",
  "boxSizing",
  "width",
  "height",
  "overflowX",
  "overflowY",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderStyle",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "fontSizeAdjust",
  "lineHeight",
  "fontFamily",
  "fontFeatureSettings",
  "textAlign",
  "textTransform",
  "textIndent",
  "textDecoration",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
] as const;

export type CaretCoordinates = {
  /** From the field's border-box top, before its own scroll. */
  top: number;
  /** From the field's border-box left, before its own scroll. */
  left: number;
  height: number;
};

/** Where character `position` of an input or textarea renders, relative to the field. */
export function getCaretCoordinates(
  element: HTMLInputElement | HTMLTextAreaElement,
  position: number,
): CaretCoordinates {
  const isInput = element.nodeName === "INPUT";
  const computed = window.getComputedStyle(element);
  const div = document.createElement("div");
  const style = div.style;

  style.position = "absolute";
  style.visibility = "hidden";
  style.top = "0";
  style.left = "-9999px";
  style.whiteSpace = isInput ? "nowrap" : "pre-wrap";
  if (!isInput) style.overflowWrap = computed.overflowWrap;
  for (const property of COPIED) {
    style[property] = computed[property];
  }
  if (isInput) style.lineHeight = computed.height;
  style.overflow = "hidden";

  const before = element.value.slice(0, position);
  // a plain space at the end of a nowrap line collapses and would not move the marker
  div.textContent = isInput ? before.replace(/\s/g, "\u00a0") : before;
  const marker = document.createElement("span");
  marker.textContent = element.value.slice(position) || ".";
  div.appendChild(marker);
  document.body.appendChild(div);

  const coordinates = {
    top: marker.offsetTop + Number.parseInt(computed.borderTopWidth, 10),
    left: marker.offsetLeft + Number.parseInt(computed.borderLeftWidth, 10),
    height: Number.parseInt(computed.lineHeight, 10) || marker.offsetHeight,
  };
  document.body.removeChild(div);
  return coordinates;
}
