// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRM_MS, ListConnection } from "./ws";
import type { ListState, Meal } from "../../shared/types";
import type { ClientMessage } from "../../shared/types";

type Listener = (event?: { data?: string }) => void;

// jsdom fournit bien un WebSocket global, mais qui tente une vraie connexion
// réseau — inutilisable en test. Un faux entièrement piloté à la main plutôt
// qu'une lib de mock, pour garder le contrôle fin sur readyState/évènements
// qu'exige la logique de reconnexion de ListConnection.
class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  closed = false;
  private listeners: Record<string, Listener[]> = {};

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: Listener): void {
    (this.listeners[type] ??= []).push(cb);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.dispatch("close");
  }

  dispatch(type: string, event?: { data?: string }): void {
    for (const cb of this.listeners[type] ?? []) cb(event);
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatch("open");
  }

  message(data: unknown): void {
    this.dispatch("message", { data: JSON.stringify(data) });
  }
}

function latest(): FakeWebSocket {
  return FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
}

describe("ListConnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("se connecte à l'URL websocket encodant le code de liste", () => {
    new ListConnection("AB/CD").connect();
    expect(latest().url).toContain("/api/lists/AB%2FCD/ws");
  });

  it("notifie les écouteurs de connexion à l'ouverture, et vide la file d'attente", () => {
    const conn = new ListConnection("ABCDEF");
    const onConn = vi.fn();
    conn.onConnectionChange(onConn);
    conn.connect();
    const msg: ClientMessage = { type: "addMeal", id: "1", title: "Pâtes" };
    conn.send(msg); // pas encore ouverte : mise en file

    latest().open();

    expect(onConn).toHaveBeenCalledWith(true);
    expect(latest().sent).toEqual([JSON.stringify(msg)]);
  });

  it("envoie immédiatement si la connexion est déjà ouverte", () => {
    const conn = new ListConnection("ABCDEF");
    conn.connect();
    latest().open();
    const msg: ClientMessage = { type: "deleteMeal", id: "1" };

    conn.send(msg);

    expect(latest().sent).toEqual([JSON.stringify(msg)]);
  });

  it("distribue les messages \"state\" aux écouteurs d'état", () => {
    const conn = new ListConnection("ABCDEF");
    const onState = vi.fn();
    conn.onState(onState);
    conn.connect();
    const state = { code: "ABCDEF", name: "Courses", meals: [], archive: [], createdAt: 0, updatedAt: 0 };

    latest().message({ type: "state", state });

    expect(onState).toHaveBeenCalledWith(state);
  });

  it("distribue les messages \"error\" aux écouteurs d'erreur", () => {
    const conn = new ListConnection("ABCDEF");
    const onError = vi.fn();
    conn.onError(onError);
    conn.connect();

    latest().message({ type: "error", message: "Boom" });

    expect(onError).toHaveBeenCalledWith("Boom");
  });

  it("ignore silencieusement un message qui n'est pas du JSON valide", () => {
    const conn = new ListConnection("ABCDEF");
    const onState = vi.fn();
    conn.onState(onState);
    conn.connect();

    expect(() => latest().dispatch("message", { data: "{ pas du json" })).not.toThrow();
    expect(onState).not.toHaveBeenCalled();
  });

  it("ignore silencieusement un type de message reconnu par aucun écouteur", () => {
    const conn = new ListConnection("ABCDEF");
    const onState = vi.fn();
    const onError = vi.fn();
    conn.onState(onState);
    conn.onError(onError);
    conn.connect();

    // Un type de message qu'aucune branche ne reconnaît (message forgé ou
    // futur type serveur pas encore géré côté client) : pas de TS ici, le
    // JSON reçu sur le fil n'est pas garanti conforme à ServerMessage.
    expect(() => latest().dispatch("message", { data: JSON.stringify({ type: "ping" }) })).not.toThrow();

    expect(onState).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("un désabonnement arrête bien les notifications futures", () => {
    const conn = new ListConnection("ABCDEF");
    const onState = vi.fn();
    const unsubscribe = conn.onState(onState);
    conn.connect();
    unsubscribe();

    latest().message({ type: "state", state: { code: "ABCDEF", name: "x", meals: [], archive: [], createdAt: 0, updatedAt: 0 } });

    expect(onState).not.toHaveBeenCalled();
  });

  it("un désabonnement d'erreur arrête bien les notifications futures", () => {
    const conn = new ListConnection("ABCDEF");
    const onError = vi.fn();
    const unsubscribe = conn.onError(onError);
    conn.connect();
    unsubscribe();

    latest().message({ type: "error", message: "Boom" });

    expect(onError).not.toHaveBeenCalled();
  });

  it("un désabonnement de connexion arrête bien les notifications futures", () => {
    const conn = new ListConnection("ABCDEF");
    const onConn = vi.fn();
    const unsubscribe = conn.onConnectionChange(onConn);
    unsubscribe();
    conn.connect();
    latest().open();

    expect(onConn).not.toHaveBeenCalled();
  });

  it("une erreur socket ferme la connexion", () => {
    const conn = new ListConnection("ABCDEF");
    conn.connect();

    latest().dispatch("error");

    expect(latest().closed).toBe(true);
  });

  it("reconnecte automatiquement après une fermeture, avec un backoff croissant plafonné, et le réinitialise à la reconnexion", () => {
    const conn = new ListConnection("ABCDEF");
    const onConn = vi.fn();
    conn.onConnectionChange(onConn);
    conn.connect();
    expect(FakeWebSocket.instances).toHaveLength(1);

    latest().close();
    expect(onConn).toHaveBeenLastCalledWith(false);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2); // 1000ms

    latest().close();
    vi.advanceTimersByTime(1699);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3); // 1000 * 1.7 = 1700ms

    // Une ouverture réussie réinitialise le délai à 1s pour la prochaine fois.
    latest().open();
    latest().close();
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(4);
  });

  it("disconnect() empêche toute reconnexion automatique", () => {
    const conn = new ListConnection("ABCDEF");
    const onConn = vi.fn();
    conn.onConnectionChange(onConn);
    conn.connect();

    conn.disconnect();

    expect(latest().closed).toBe(true);
    onConn.mockClear();
    vi.advanceTimersByTime(20_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(onConn).not.toHaveBeenCalled();
  });

  it("disconnect() annule un reconnect déjà programmé", () => {
    const conn = new ListConnection("ABCDEF");
    conn.connect();
    latest().close(); // programme un reconnect dans 1000ms

    conn.disconnect();
    vi.advanceTimersByTime(20_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("disconnect() avant toute connexion ne lève pas", () => {
    expect(() => new ListConnection("ABCDEF").disconnect()).not.toThrow();
  });

  it("send() avant connect() met en file sans lever", () => {
    const conn = new ListConnection("ABCDEF");
    const msg: ClientMessage = { type: "deleteMeal", id: "1" };
    expect(() => conn.send(msg)).not.toThrow();
    conn.connect();
    latest().open();
    expect(latest().sent).toEqual([JSON.stringify(msg)]);
  });

  it("send() pendant la connexion (pas encore ouverte) met en file au lieu d'envoyer", () => {
    const conn = new ListConnection("ABCDEF");
    conn.connect();
    const msg: ClientMessage = { type: "deleteMeal", id: "1" };

    conn.send(msg);

    expect(latest().sent).toEqual([]);
  });
});

describe("contrôle de la donnée enregistrée (DATA-03)", () => {
  const meal = (over: Partial<Meal> = {}): Meal => ({ id: "m1", title: "Pâtes", status: "idee", note: null, source: "", comment: "", order: 0, createdAt: 0, updatedAt: 0, doneAt: null, images: [], prepTime: null, plannedDate: null, later: false, ...over });
  const state = (over: Partial<ListState> = {}): ListState => ({ code: "ABCDEF", name: "Courses", meals: [], archive: [], createdAt: 0, updatedAt: 0, ...over });
  const ADD: ClientMessage = { type: "addMeal", id: "m1", title: "Pâtes" };
  const emit = (s: ListState) => latest().message({ type: "state", state: s });

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function watched() {
    const conn = new ListConnection("ABCDEF");
    const unconfirmed = vi.fn();
    const confirmed = vi.fn();
    conn.onUnconfirmed(unconfirmed);
    conn.onConfirmed(confirmed);
    conn.connect();
    latest().open();
    return { conn, unconfirmed, confirmed };
  }

  it("un état qui porte la donnée avant le délai ne déclenche rien", () => {
    const { conn, unconfirmed, confirmed } = watched();
    conn.send(ADD);
    emit(state({ meals: [meal()] }));
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(unconfirmed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("sans la donnée après le délai, prévient avec le libellé et de quoi renvoyer", () => {
    const { conn, unconfirmed } = watched();
    conn.send(ADD);
    emit(state());
    vi.advanceTimersByTime(CONFIRM_MS - 1);
    expect(unconfirmed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(unconfirmed).toHaveBeenCalledExactlyOnceWith({ key: "addMeal:m1", label: "Le repas « Pâtes » n'a pas été ajouté.", retry: expect.any(Function) });
  });

  it("sans aucun état reçu, prévient aussi", () => {
    const { conn, unconfirmed } = watched();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
  });

  it("un état qui arrive après l'alerte la fait tomber, une seule fois", () => {
    const { conn, unconfirmed, confirmed } = watched();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
    emit(state({ meals: [meal()] }));
    expect(confirmed).toHaveBeenCalledExactlyOnceWith("addMeal:m1");
    emit(state({ meals: [meal()] }));
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it("« renvoyer » repart avec le même message, de nouveau suivi, et retire l'alerte", () => {
    const { conn, unconfirmed, confirmed } = watched();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    latest().sent.length = 0;
    unconfirmed.mock.calls[0][0].retry();
    expect(latest().sent).toEqual([JSON.stringify(ADD)]);
    expect(confirmed).toHaveBeenCalledExactlyOnceWith("addMeal:m1");
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledTimes(2);
  });

  it("une demande plus récente de même clé remplace la précédente", () => {
    const { conn, unconfirmed } = watched();
    conn.send({ type: "renameList", name: "A" });
    vi.advanceTimersByTime(CONFIRM_MS - 100);
    conn.send({ type: "renameList", name: "B" });
    vi.advanceTimersByTime(100);
    expect(unconfirmed).not.toHaveBeenCalled();
    emit(state({ name: "B" }));
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).not.toHaveBeenCalled();
  });

  it("remplacer une demande déjà signalée retire son alerte", () => {
    const { conn, confirmed } = watched();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    conn.send(ADD);
    expect(confirmed).toHaveBeenCalledExactlyOnceWith("addMeal:m1");
  });

  it("des demandes de clés différentes sont suivies chacune", () => {
    const { conn, unconfirmed } = watched();
    conn.send(ADD);
    conn.send({ type: "renameList", name: "Semaine" });
    emit(state({ meals: [meal()] }));
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "renameList" }));
  });

  it("une erreur du serveur met fin au suivi : son message suffit", () => {
    const { conn, unconfirmed, confirmed } = watched();
    conn.send(ADD);
    latest().message({ type: "error", message: "Boom" });
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(unconfirmed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("une erreur retire aussi une alerte déjà affichée", () => {
    const { conn, confirmed } = watched();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    latest().message({ type: "error", message: "Boom" });
    expect(confirmed).toHaveBeenCalledExactlyOnceWith("addMeal:m1");
  });

  it("hors ligne, le délai ne court qu'une fois le message parti", () => {
    const conn = new ListConnection("ABCDEF");
    const unconfirmed = vi.fn();
    conn.onUnconfirmed(unconfirmed);
    conn.send(ADD);
    conn.connect();
    vi.advanceTimersByTime(CONFIRM_MS * 3);
    expect(unconfirmed).not.toHaveBeenCalled();
    latest().open();
    vi.advanceTimersByTime(CONFIRM_MS - 1);
    expect(unconfirmed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
  });

  it("hors ligne, deux demandes de même clé : seule la plus récente est suivie", () => {
    const conn = new ListConnection("ABCDEF");
    const unconfirmed = vi.fn();
    conn.onUnconfirmed(unconfirmed);
    conn.send({ type: "renameList", name: "A" });
    conn.send({ type: "renameList", name: "B" });
    conn.connect();
    latest().open();
    expect(latest().sent).toHaveLength(2);
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
  });

  it("un message sans attente (sync) n'est pas suivi", () => {
    const { conn, unconfirmed } = watched();
    conn.send({ type: "sync" });
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(unconfirmed).not.toHaveBeenCalled();
  });

  it("une donnée déjà portée par le dernier état est reconnue au délai", () => {
    const { conn, unconfirmed, confirmed } = watched();
    emit(state({ meals: [meal()] }));
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(unconfirmed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("se déconnecter annule les contrôles en attente et retire les alertes", () => {
    const { conn, unconfirmed, confirmed } = watched();
    conn.send(ADD);
    conn.send({ type: "renameList", name: "X" });
    vi.advanceTimersByTime(CONFIRM_MS);
    expect(unconfirmed).toHaveBeenCalledTimes(2);
    conn.send({ type: "deleteMeal", id: "m1" });
    conn.disconnect();
    expect(confirmed).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(CONFIRM_MS * 2);
    expect(unconfirmed).toHaveBeenCalledTimes(2);
  });

  it("on peut se désabonner", () => {
    const conn = new ListConnection("ABCDEF");
    const a = vi.fn();
    const b = vi.fn();
    conn.onUnconfirmed(a)();
    conn.onConfirmed(b)();
    conn.connect();
    latest().open();
    conn.send(ADD);
    vi.advanceTimersByTime(CONFIRM_MS);
    emit(state({ meals: [meal()] }));
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });
});
