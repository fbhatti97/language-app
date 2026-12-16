// Tiny bus: the app announces "local progress/settings changed" here; the
// sync layer (if enabled) subscribes and schedules a debounced push.
type Listener = () => void;
const listeners = new Set<Listener>();

export function emitLocalChange() { listeners.forEach((l) => l()); }
export function onLocalChange(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
