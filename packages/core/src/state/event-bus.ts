export type EventListener<T> = (payload: T) => void;

export class EventBus<TEventMap extends { [K in keyof TEventMap]: any }> {
  private readonly listeners = new Map<keyof TEventMap, Set<EventListener<any>>>();

  on<K extends keyof TEventMap>(event: K, listener: EventListener<TEventMap[K]>): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(listener);
    return () => this.off(event, listener);
  }

  off<K extends keyof TEventMap>(event: K, listener: EventListener<TEventMap[K]>): void {
    this.listeners.get(event)?.delete(listener);
  }

  /**
   * Calls every listener of `event`. A listener that throws is reported with `console.error`
   * and the other listeners still run, so one bug cannot stop the rest.
   */
  emit<K extends keyof TEventMap>(event: K, payload: TEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    for (const listener of [...bucket]) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`[stramien] ${String(event)} listener failed.`, err);
      }
    }
  }

  hasListeners<K extends keyof TEventMap>(event: K): boolean {
    return (this.listeners.get(event)?.size ?? 0) > 0;
  }

  clear(): void {
    this.listeners.clear();
  }
}
