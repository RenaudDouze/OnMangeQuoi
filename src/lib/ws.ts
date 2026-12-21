import type { ClientMessage, ServerMessage, ListState } from "../../shared/types";
import { wsUrl } from "./syncWorker";
import { expectationFor, type Expectation } from "./expectation";

// DATA-03 : au-delà de ce délai sans retrouver dans l'état reçu ce qu'on a
// envoyé, on prévient l'utilisateur. Court pour rester utile, assez long pour
// laisser passer l'état renvoyé par le serveur.
export const CONFIRM_MS = 3000;

export interface Unconfirmed {
  key: string;
  label: string;
  retry: () => void;
}

interface Pending {
  msg: ClientMessage;
  expectation: Expectation;
  alerted: boolean;
}

interface Queued {
  msg: ClientMessage;
  pending: Pending | undefined;
}

type StateListener = (state: ListState) => void;
type ErrorListener = (message: string) => void;
type ConnListener = (connected: boolean) => void;

export class ListConnection {
  private ws: WebSocket | null = null;
  private reconnectDelay = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  // Posé par connect() avant toute lecture.
  private closedByUser: boolean | undefined;
  private queue: Queued[] = [];
  private lastState: ListState | null = null;
  private pending = new Map<string, Pending>();
  private stateListeners = new Set<StateListener>();
  private errorListeners = new Set<ErrorListener>();
  private connListeners = new Set<ConnListener>();
  private unconfirmedListeners = new Set<(unconfirmed: Unconfirmed) => void>();
  private confirmedListeners = new Set<(key: string) => void>();

  constructor(private code: string) {}

  connect(): void {
    this.closedByUser = false;
    const url = wsUrl(`/api/lists/${encodeURIComponent(this.code)}/ws`);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.reconnectDelay = 1000;
      for (const listener of this.connListeners) listener(true);
      for (const queued of this.queue.splice(0)) this.transmit(this.ws!, queued);
    });

    ws.addEventListener("message", (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data as string);
      } catch {
        return;
      }
      if (msg.type === "state") {
        this.lastState = msg.state;
        this.settleConfirmed(msg.state);
        for (const listener of this.stateListeners) listener(msg.state);
      } else if (msg.type === "error") {
        // Le message d'erreur dit déjà pourquoi : pas d'alerte en plus.
        for (const key of [...this.pending.keys()]) this.settle(key);
        for (const listener of this.errorListeners) listener(msg.message);
      }
    });

    ws.addEventListener("close", () => this.scheduleReconnect());
    ws.addEventListener("error", () => ws.close());
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    for (const listener of this.connListeners) listener(false);
    this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 1.7, 15000);
  }

  disconnect(): void {
    this.closedByUser = true;
    clearTimeout(this.reconnectTimer);
    for (const key of [...this.pending.keys()]) this.settle(key);
    this.ws?.close();
  }

  send(msg: ClientMessage): void {
    const expectation = expectationFor(msg);
    let pending: Pending | undefined;
    if (expectation !== null) {
      // Une demande plus récente remplace la précédente (et son alerte).
      this.settle(expectation.key);
      pending = { msg, expectation, alerted: false };
      this.pending.set(expectation.key, pending);
    }
    const queued = { msg, pending };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.transmit(this.ws, queued);
    else this.queue.push(queued);
  }

  // Le délai de confirmation ne court qu'une fois le message réellement parti.
  private transmit(ws: WebSocket, queued: Queued): void {
    ws.send(JSON.stringify(queued.msg));
    const { pending } = queued;
    if (pending !== undefined) setTimeout(() => this.check(pending), CONFIRM_MS);
  }

  // Le délai n'est jamais annulé : une demande réglée, remplacée ou abandonnée n'est plus dans `pending`, et le contrôle s'arrête là.
  private check(pending: Pending): void {
    const { key, label } = pending.expectation;
    // Le dernier état peut porter la donnée sans qu'un nouvel état soit venu le dire.
    if (this.lastState !== null) this.settleConfirmed(this.lastState);
    if (this.pending.get(key) !== pending) return;
    pending.alerted = true;
    for (const listener of this.unconfirmedListeners) listener({ key, label, retry: () => this.send(pending.msg) });
  }

  private settleConfirmed(state: ListState): void {
    for (const [key, pending] of this.pending) if (pending.expectation.confirmed(state)) this.settle(key);
  }

  // Fin du suivi d'une demande ; si une alerte était affichée, elle tombe.
  private settle(key: string): void {
    const pending = this.pending.get(key);
    if (pending === undefined) return;
    this.pending.delete(key);
    if (pending.alerted) for (const listener of this.confirmedListeners) listener(key);
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  onConnectionChange(listener: ConnListener): () => void {
    this.connListeners.add(listener);
    return () => this.connListeners.delete(listener);
  }

  // Une demande envoyée mais absente de l'état reçu : à signaler avec « Renvoyer ».
  onUnconfirmed(listener: (unconfirmed: Unconfirmed) => void): () => void {
    this.unconfirmedListeners.add(listener);
    return () => this.unconfirmedListeners.delete(listener);
  }

  // L'alerte de cette clé n'a plus lieu d'être (l'état porte la donnée, ou la demande est remplacée).
  onConfirmed(listener: (key: string) => void): () => void {
    this.confirmedListeners.add(listener);
    return () => this.confirmedListeners.delete(listener);
  }
}
