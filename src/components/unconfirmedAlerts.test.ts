// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { Unconfirmed } from "../lib/ws";
import { unconfirmedAlerts } from "./unconfirmedAlerts";

function mount() {
  let onUnconfirmed: (u: Unconfirmed) => void = () => {};
  let onConfirmed: (key: string) => void = () => {};
  const zone = unconfirmedAlerts({
    onUnconfirmed: (fn) => (onUnconfirmed = fn),
    onConfirmed: (fn) => (onConfirmed = fn),
  });
  return { zone, unconfirmed: (u: Unconfirmed) => onUnconfirmed(u), confirmed: (key: string) => onConfirmed(key) };
}
const texts = (zone: HTMLElement) => Array.from(zone.querySelectorAll("p")).map((p) => p.firstChild!.textContent);

describe("unconfirmedAlerts", () => {
  it("est vide tant que tout va bien", () => {
    const { zone } = mount();
    expect(zone.className).toBe("unconfirmed-alerts");
    expect(zone.children).toHaveLength(0);
  });

  it("affiche une alerte avec « Renvoyer » qui relance la demande", () => {
    const { zone, unconfirmed } = mount();
    const retry = vi.fn();
    unconfirmed({ key: "renameList", label: "Le nom de la liste n'a pas été enregistré.", retry });
    const alert = zone.querySelector("p")!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe("Le nom de la liste n'a pas été enregistré. Renvoyer");
    const button = alert.querySelector("button")!;
    expect(button.type).toBe("button");
    expect(button.textContent).toBe("Renvoyer");
    button.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("une alerte par demande ; la même demande remplace son alerte", () => {
    const { zone, unconfirmed } = mount();
    unconfirmed({ key: "a", label: "A", retry: vi.fn() });
    unconfirmed({ key: "b", label: "B", retry: vi.fn() });
    expect(zone.querySelectorAll("p")).toHaveLength(2);
    unconfirmed({ key: "a", label: "A bis", retry: vi.fn() });
    expect(texts(zone)).toEqual(["B ", "A bis "]);
  });

  it("l'alerte tombe quand la donnée est portée ; une autre clé ne la touche pas", () => {
    const { zone, unconfirmed, confirmed } = mount();
    unconfirmed({ key: "a", label: "A", retry: vi.fn() });
    unconfirmed({ key: "b", label: "B", retry: vi.fn() });
    confirmed("a");
    expect(texts(zone)).toEqual(["B "]);
    confirmed("a");
    expect(zone.querySelectorAll("p")).toHaveLength(1);
    unconfirmed({ key: "a", label: "A de nouveau", retry: vi.fn() });
    expect(zone.querySelectorAll("p")).toHaveLength(2);
  });

  it("la clé peut contenir des guillemets (id fourni par le client)", () => {
    const { zone, unconfirmed, confirmed } = mount();
    unconfirmed({ key: 'addMeal:a"]b', label: "A", retry: vi.fn() });
    confirmed('addMeal:a"]b');
    expect(zone.querySelectorAll("p")).toHaveLength(0);
  });
});
