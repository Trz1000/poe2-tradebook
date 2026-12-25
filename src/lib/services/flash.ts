export type FlashKind = "info" | "success" | "alert";

export interface FlashMessage {
  id: number;
  kind: FlashKind;
  text: string;
}

type Listener = (messages: FlashMessage[]) => void;

let nextId = 1;
let messages: FlashMessage[] = [];
const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  const snapshot = [...messages];
  for (const fn of listeners) fn(snapshot);
}

export function pushFlash(text: string, kind: FlashKind = "info", durationMs = 2600): number {
  const id = nextId++;
  messages = [...messages.slice(-3), { id, kind, text }];
  emit();
  const timer = setTimeout(() => dismissFlash(id), durationMs);
  timers.set(id, timer);
  return id;
}

export function dismissFlash(id: number): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const prev = messages.length;
  messages = messages.filter((m) => m.id !== id);
  if (messages.length !== prev) emit();
}

export function subscribeFlash(listener: Listener): () => void {
  listeners.add(listener);
  listener([...messages]);
  return () => listeners.delete(listener);
}

/** Also display a lightweight bottom-center toast on the host page. */
export function showHostToast(text: string, kind: FlashKind = "info", durationMs = 2400): void {
  if (typeof document === "undefined") return;
  let container = document.querySelector<HTMLDivElement>(".el-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.className = "el-toast-container";
    document.body.appendChild(container);
  }
  const el = document.createElement("div");
  el.className = `el-toast el-toast--${kind}`;
  el.textContent = text;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
    if (container && container.childElementCount === 0) {
      container.remove();
    }
  }, durationMs);
}
