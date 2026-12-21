import type { Unconfirmed } from "../lib/ws";

interface Source {
  onUnconfirmed: (listener: (unconfirmed: Unconfirmed) => void) => unknown;
  onConfirmed: (listener: (key: string) => void) => unknown;
}

// DATA-03 : ce que le serveur a enregistré n'est pas ce qu'on lui a envoyé.
// Une alerte par demande, avec « Renvoyer » ; elle tombe quand l'état porte la
// donnée attendue. L'élément est vide (donc muet) tant que tout va bien.
export function unconfirmedAlerts(connection: Source): HTMLElement {
  const zone = document.createElement("div");
  zone.className = "unconfirmed-alerts";
  // Parcours plutôt que sélecteur : la clé contient un id fourni par le client.
  const remove = (key: string) => Array.from(zone.children).find((row) => row.getAttribute("data-key") === key)?.remove();
  connection.onUnconfirmed(({ key, label, retry }) => {
    remove(key);
    const row = document.createElement("p");
    row.setAttribute("role", "alert");
    row.setAttribute("data-key", key);
    row.append(`${label} `);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Renvoyer";
    button.addEventListener("click", retry);
    row.append(button);
    zone.append(row);
  });
  connection.onConfirmed(remove);
  return zone;
}
