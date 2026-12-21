import type { ClientMessage, ListState, Meal } from "../../shared/types";
import { MAX_COMMENT_LENGTH, MAX_LIST_NAME_LENGTH, MAX_SOURCE_LENGTH, MAX_TITLE_LENGTH } from "../../shared/types";

// DATA-03 : le serveur est garant de la donnée. Pour chaque message qui en
// modifie une, ce qu'on doit retrouver dans l'état suivant. Le client ne
// calcule rien ici, il compare : seules les bornes et le rognage d'espaces
// que le serveur applique (voir worker/reducer.ts) sont tolérés.
export interface Expectation {
  // Une demande plus récente avec la même clé remplace la précédente.
  key: string;
  // Ce que dit l'alerte quand l'état ne porte pas ce qu'on a envoyé.
  label: string;
  confirmed: (state: ListState) => boolean;
}

const findMeal = (state: ListState, id: string): Meal | undefined => state.meals.find((meal) => meal.id === id) ?? state.archive.find((meal) => meal.id === id);

// Un repas qui n'existe plus (supprimé depuis un autre appareil) n'a plus rien à enregistrer : pas d'alerte.
const onMeal = (id: string, test: (meal: Meal) => boolean) => (state: ListState) => {
  const meal = findMeal(state, id);
  return meal === undefined || test(meal);
};

const fit = (text: string, max: number): string => text.trim().slice(0, max);

export function expectationFor(msg: ClientMessage): Expectation | null {
  switch (msg.type) {
    case "renameList": {
      const name = fit(msg.name, MAX_LIST_NAME_LENGTH);
      // Un nom vide est ignoré par le serveur : rien à retrouver.
      if (name === "") return null;
      return { key: "renameList", label: "Le nom de la liste n'a pas été enregistré.", confirmed: (state) => state.name === name };
    }

    case "addMeal": {
      const title = fit(msg.title, MAX_TITLE_LENGTH);
      return {
        key: `addMeal:${msg.id}`,
        label: `Le repas « ${title} » n'a pas été ajouté.`,
        confirmed: (state) => findMeal(state, msg.id)?.title === title,
      };
    }

    case "updateMeal": {
      const checks: ((meal: Meal) => boolean)[] = [];
      const fields: string[] = [];
      if (msg.title !== undefined) {
        const title = fit(msg.title, MAX_TITLE_LENGTH);
        // Un titre vide est ignoré par le serveur.
        if (title !== "") {
          fields.push("title");
          checks.push((meal) => meal.title === title);
        }
      }
      if (msg.source !== undefined) {
        const source = msg.source.slice(0, MAX_SOURCE_LENGTH);
        fields.push("source");
        checks.push((meal) => meal.source === source);
      }
      if (msg.comment !== undefined) {
        const comment = msg.comment.slice(0, MAX_COMMENT_LENGTH);
        fields.push("comment");
        checks.push((meal) => meal.comment === comment);
      }
      if (fields.length === 0) return null;
      return {
        key: `updateMeal:${msg.id}:${fields.join("+")}`,
        label: "La modification du repas n'a pas été enregistrée.",
        confirmed: onMeal(msg.id, (meal) => checks.every((check) => check(meal))),
      };
    }

    case "setMealStatus":
      return {
        key: `setMealStatus:${msg.id}`,
        label: "Le statut du repas n'a pas été enregistré.",
        confirmed: onMeal(msg.id, (meal) => meal.status === msg.status && (msg.doneAt === undefined || meal.doneAt === msg.doneAt)),
      };

    case "setMealNote":
      return { key: `setMealNote:${msg.id}`, label: "La note du repas n'a pas été enregistrée.", confirmed: onMeal(msg.id, (meal) => meal.note === msg.note) };

    case "setMealPrepTime":
      return {
        key: `setMealPrepTime:${msg.id}`,
        label: "Le temps de préparation n'a pas été enregistré.",
        confirmed: onMeal(msg.id, (meal) => meal.prepTime === msg.prepTime),
      };

    case "setMealPlannedDate":
      return {
        key: `setMealPlannedDate:${msg.id}`,
        label: "La date prévue du repas n'a pas été enregistrée.",
        confirmed: onMeal(msg.id, (meal) => meal.plannedDate === msg.plannedDate),
      };

    case "setMealLater":
      return {
        key: `setMealLater:${msg.id}`,
        label: "Le classement « pour la semaine » ou « pour plus tard » n'a pas été enregistré.",
        confirmed: onMeal(msg.id, (meal) => meal.later === msg.later),
      };

    case "deleteMeal":
      return {
        key: `deleteMeal:${msg.id}`,
        label: "La suppression du repas n'a pas été enregistrée.",
        confirmed: (state) => !state.meals.some((meal) => meal.id === msg.id),
      };

    case "deleteArchivedMeal":
      return {
        key: `deleteArchivedMeal:${msg.id}`,
        label: "La suppression du repas n'a pas été enregistrée.",
        confirmed: (state) => !state.archive.some((meal) => meal.id === msg.id),
      };

    case "restoreDeletedMeal":
      return {
        key: `restoreDeletedMeal:${msg.meal.id}`,
        label: "L'annulation de la suppression n'a pas été enregistrée.",
        confirmed: (state) => findMeal(state, msg.meal.id) !== undefined,
      };

    case "restoreMeal":
      return {
        key: `restoreMeal:${msg.id}`,
        label: "Le retour du repas dans la liste n'a pas été enregistré.",
        confirmed: (state) => !state.archive.some((meal) => meal.id === msg.id),
      };

    case "reorderMeals":
      return {
        key: "reorderMeals",
        label: "Le nouvel ordre des repas n'a pas été enregistré.",
        confirmed: (state) => state.meals.every((meal) => {
          const position = msg.orderedIds.indexOf(meal.id);
          return position === -1 || meal.order === position;
        }),
      };

    // Pas d'attente : "sync" ne modifie rien ; les photos passent par une route HTTP
    // (le serveur rejoue lui-même addMealImage/removeMealImage) ; l'import est
    // revalidé repas par repas et fusionné, sans état final comparable à ce qu'on envoie.
    case "sync":
    case "addMealImage":
    case "removeMealImage":
    case "importState":
      return null;
  }
}
