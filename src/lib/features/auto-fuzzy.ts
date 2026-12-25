import { SELECTORS } from "../trade/selectors";

export function isAutoFuzzyEnabled(): boolean {
  return document.documentElement.dataset.elAutoFuzzy === "1";
}

export function shouldAutoFuzzyInput(
  input: HTMLInputElement,
  event: InputEvent | { isComposing?: boolean; inputType?: string }
): boolean {
  if (!isAutoFuzzyEnabled()) return false;
  if (
    input.readOnly ||
    input.disabled ||
    input.hasAttribute("readonly") ||
    input.hasAttribute("disabled")
  ) {
    return false;
  }
  const type = (input.type || input.getAttribute("type") || "text").toLowerCase();
  if (type !== "" && type !== "text" && type !== "search") return false;
  if ("isComposing" in event && event.isComposing) return false;
  const inputType = event.inputType ?? "";
  if (inputType.startsWith("delete")) return false;
  if (!input.matches(SELECTORS.multiselectInput)) return false;
  const val = input.value;
  if (!val || val.startsWith("~")) return false;
  return true;
}

export function installAutoFuzzyListener(): () => void {
  const handler = (ev: Event) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const inputEv = ev as InputEvent;
    if (!shouldAutoFuzzyInput(target, inputEv)) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    target.setRangeText("~", 0, 0, "preserve");
    // Preserve caret after inserting leading "~"
    const shiftedStart = Math.min(target.value.length, start + (start === 0 ? 1 : 0));
    const shiftedEnd = Math.min(target.value.length, end + (end === 0 ? 1 : 0));
    if (start === 0 && end === 0) {
      target.setSelectionRange(shiftedStart, shiftedEnd);
    }
  };
  document.addEventListener("input", handler, true);
  return () => document.removeEventListener("input", handler, true);
}
