import { describe, expect, it } from "vitest";
import type { ClientMessage, ListState, Meal } from "../../shared/types";
import { MAX_COMMENT_LENGTH, MAX_LIST_NAME_LENGTH, MAX_SOURCE_LENGTH, MAX_TITLE_LENGTH } from "../../shared/types";
import { expectationFor } from "./expectation";

const meal = (over: Partial<Meal> = {}): Meal => ({
  id: "m1",
  title: "Pâtes",
  status: "idee",
  note: null,
  source: "",
  comment: "",
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  images: [],
  prepTime: null,
  plannedDate: null,
  later: false,
  ...over,
});
const state = (over: Partial<ListState> = {}): ListState => ({ code: "ABCDEF", name: "Courses", meals: [], archive: [], createdAt: 0, updatedAt: 0, ...over });
const ok = (msg: ClientMessage, s: ListState) => expectationFor(msg)!.confirmed(s);

describe("expectationFor", () => {
  it("n'attend rien de sync, des photos (route HTTP) ni de l'import", () => {
    expect(expectationFor({ type: "sync" })).toBeNull();
    expect(expectationFor({ type: "addMealImage", id: "m1", imageId: "i" })).toBeNull();
    expect(expectationFor({ type: "removeMealImage", id: "m1", imageId: "i" })).toBeNull();
    expect(expectationFor({ type: "importState", mode: "merge", data: { name: "x", meals: [], archive: [] } })).toBeNull();
  });

  describe("renameList", () => {
    it("le nom enregistré, rogné comme le fait le serveur", () => {
      expect(ok({ type: "renameList", name: "  Semaine  " }, state({ name: "Semaine" }))).toBe(true);
      expect(ok({ type: "renameList", name: "Semaine" }, state({ name: "Courses" }))).toBe(false);
      const long = "x".repeat(MAX_LIST_NAME_LENGTH + 10);
      expect(ok({ type: "renameList", name: long }, state({ name: "x".repeat(MAX_LIST_NAME_LENGTH) }))).toBe(true);
    });
    it("un nom vide est ignoré par le serveur : rien à attendre", () => {
      expect(expectationFor({ type: "renameList", name: "   " })).toBeNull();
    });
  });

  describe("addMeal", () => {
    const msg: ClientMessage = { type: "addMeal", id: "m1", title: "  Pâtes " };
    it("le repas existe avec son titre, actif ou archivé", () => {
      expect(ok(msg, state({ meals: [meal()] }))).toBe(true);
      expect(ok(msg, state({ archive: [meal()] }))).toBe(true);
      expect(ok(msg, state({ meals: [meal({ title: "Riz" })] }))).toBe(false);
      expect(ok(msg, state())).toBe(false);
      expect(ok(msg, state({ meals: [meal({ id: "m2" })] }))).toBe(false);
    });
    it("titre borné comme le serveur ; clé et libellé", () => {
      const long: ClientMessage = { type: "addMeal", id: "m1", title: "y".repeat(MAX_TITLE_LENGTH + 5) };
      expect(ok(long, state({ meals: [meal({ title: "y".repeat(MAX_TITLE_LENGTH) })] }))).toBe(true);
      const e = expectationFor(msg)!;
      expect(e.key).toBe("addMeal:m1");
      expect(e.label).toBe("Le repas « Pâtes » n'a pas été ajouté.");
    });
  });

  describe("updateMeal", () => {
    it("titre, source et commentaire, chacun borné comme le serveur", () => {
      const msg: ClientMessage = { type: "updateMeal", id: "m1", title: " Riz ", source: "livre", comment: "bon" };
      expect(ok(msg, state({ meals: [meal({ title: "Riz", source: "livre", comment: "bon" })] }))).toBe(true);
      expect(ok(msg, state({ meals: [meal({ title: "Pâtes", source: "livre", comment: "bon" })] }))).toBe(false);
      expect(ok(msg, state({ meals: [meal({ title: "Riz", source: "autre", comment: "bon" })] }))).toBe(false);
      expect(ok(msg, state({ meals: [meal({ title: "Riz", source: "livre", comment: "non" })] }))).toBe(false);
      const long: ClientMessage = { type: "updateMeal", id: "m1", source: "s".repeat(MAX_SOURCE_LENGTH + 3), comment: "c".repeat(MAX_COMMENT_LENGTH + 3) };
      expect(ok(long, state({ meals: [meal({ source: "s".repeat(MAX_SOURCE_LENGTH), comment: "c".repeat(MAX_COMMENT_LENGTH) })] }))).toBe(true);
    });
    it("un titre vide est ignoré par le serveur ; sans champ, rien à attendre", () => {
      const e = expectationFor({ type: "updateMeal", id: "m1", title: "  ", comment: "x" })!;
      expect(e.key).toBe("updateMeal:m1:comment");
      expect(e.confirmed(state({ meals: [meal({ title: "Pâtes", comment: "x" })] }))).toBe(true);
      expect(expectationFor({ type: "updateMeal", id: "m1", title: " " })).toBeNull();
      expect(expectationFor({ type: "updateMeal", id: "m1" })).toBeNull();
    });
    it("une source ou un commentaire vide se vérifie aussi ; la clé distingue les champs", () => {
      expect(ok({ type: "updateMeal", id: "m1", source: "" }, state({ meals: [meal({ source: "x" })] }))).toBe(false);
      expect(ok({ type: "updateMeal", id: "m1", comment: "" }, state({ meals: [meal({ comment: "x" })] }))).toBe(false);
      expect(expectationFor({ type: "updateMeal", id: "m1", title: "a", source: "b", comment: "c" })!.key).toBe("updateMeal:m1:title+source+comment");
      expect(expectationFor({ type: "updateMeal", id: "m1", comment: "c" })!.label).toBe("La modification du repas n'a pas été enregistrée.");
    });
    it("un repas supprimé entre-temps n'a plus rien à enregistrer", () => {
      expect(ok({ type: "updateMeal", id: "m1", title: "Riz" }, state())).toBe(true);
    });
    it("retrouve le bon repas dans l'historique", () => {
      expect(ok({ type: "updateMeal", id: "m2", title: "Riz" }, state({ archive: [meal(), meal({ id: "m2", title: "Riz" })] }))).toBe(true);
      expect(ok({ type: "updateMeal", id: "m2", title: "Riz" }, state({ archive: [meal({ title: "Riz" }), meal({ id: "m2" })] }))).toBe(false);
    });
    it("regarde le bon repas", () => {
      expect(ok({ type: "updateMeal", id: "m2", title: "Riz" }, state({ meals: [meal(), meal({ id: "m2", title: "Riz" })] }))).toBe(true);
      expect(ok({ type: "updateMeal", id: "m2", title: "Riz" }, state({ meals: [meal({ title: "Riz" }), meal({ id: "m2" })] }))).toBe(false);
    });
  });

  const fields: [ClientMessage, Partial<Meal>, Partial<Meal>, string, string][] = [
    [{ type: "setMealStatus", id: "m1", status: "validee" }, { status: "validee" }, { status: "idee" }, "setMealStatus:m1", "Le statut du repas n'a pas été enregistré."],
    [{ type: "setMealNote", id: "m1", note: "mouais" }, { note: "mouais" }, { note: null }, "setMealNote:m1", "La note du repas n'a pas été enregistrée."],
    [{ type: "setMealNote", id: "m1", note: null }, { note: null }, { note: "mouais" }, "setMealNote:m1", "La note du repas n'a pas été enregistrée."],
    [{ type: "setMealPrepTime", id: "m1", prepTime: "long" }, { prepTime: "long" }, { prepTime: null }, "setMealPrepTime:m1", "Le temps de préparation n'a pas été enregistré."],
    [{ type: "setMealPlannedDate", id: "m1", plannedDate: 5 }, { plannedDate: 5 }, { plannedDate: null }, "setMealPlannedDate:m1", "La date prévue du repas n'a pas été enregistrée."],
    [{ type: "setMealPlannedDate", id: "m1", plannedDate: null }, { plannedDate: null }, { plannedDate: 5 }, "setMealPlannedDate:m1", "La date prévue du repas n'a pas été enregistrée."],
    [{ type: "setMealLater", id: "m1", later: true }, { later: true }, { later: false }, "setMealLater:m1", "Le classement « pour la semaine » ou « pour plus tard » n'a pas été enregistré."],
  ];
  it.each(fields)("%j", (msg, good, bad, key, label) => {
    expect(ok(msg, state({ meals: [meal(good)] }))).toBe(true);
    expect(ok(msg, state({ archive: [meal(good)] }))).toBe(true);
    expect(ok(msg, state({ meals: [meal(bad)] }))).toBe(false);
    expect(ok(msg, state({ meals: [meal({ id: "autre", ...good }), meal({ ...bad })] }))).toBe(false);
    expect(ok(msg, state())).toBe(true); // repas supprimé entre-temps
    const e = expectationFor(msg)!;
    expect(e.key).toBe(key);
    expect(e.label).toBe(label);
  });

  it("setMealStatus « fait » : la date choisie doit être retenue", () => {
    const msg: ClientMessage = { type: "setMealStatus", id: "m1", status: "fait", doneAt: 100 };
    expect(ok(msg, state({ archive: [meal({ status: "fait", doneAt: 100 })] }))).toBe(true);
    expect(ok(msg, state({ archive: [meal({ status: "fait", doneAt: 200 })] }))).toBe(false);
    expect(ok({ type: "setMealStatus", id: "m1", status: "fait" }, state({ archive: [meal({ status: "fait", doneAt: 200 })] }))).toBe(true);
  });

  it("deleteMeal et deleteArchivedMeal : le repas a disparu de la bonne liste", () => {
    expect(ok({ type: "deleteMeal", id: "m1" }, state())).toBe(true);
    expect(ok({ type: "deleteMeal", id: "m1" }, state({ meals: [meal()] }))).toBe(false);
    expect(ok({ type: "deleteMeal", id: "m1" }, state({ meals: [meal({ id: "m2" })] }))).toBe(true);
    expect(ok({ type: "deleteArchivedMeal", id: "m1" }, state())).toBe(true);
    expect(ok({ type: "deleteArchivedMeal", id: "m1" }, state({ archive: [meal()] }))).toBe(false);
    expect(ok({ type: "deleteArchivedMeal", id: "m1" }, state({ archive: [meal({ id: "m2" })] }))).toBe(true);
    expect(expectationFor({ type: "deleteMeal", id: "m1" })!.key).toBe("deleteMeal:m1");
    expect(expectationFor({ type: "deleteArchivedMeal", id: "m1" })!.key).toBe("deleteArchivedMeal:m1");
    expect(expectationFor({ type: "deleteMeal", id: "m1" })!.label).toBe("La suppression du repas n'a pas été enregistrée.");
    expect(expectationFor({ type: "deleteArchivedMeal", id: "m1" })!.label).toBe("La suppression du repas n'a pas été enregistrée.");
  });

  it("restoreDeletedMeal : le repas est revenu", () => {
    const msg: ClientMessage = { type: "restoreDeletedMeal", meal: meal() };
    expect(ok(msg, state({ meals: [meal()] }))).toBe(true);
    expect(ok(msg, state({ archive: [meal()] }))).toBe(true);
    expect(ok(msg, state())).toBe(false);
    expect(ok(msg, state({ meals: [meal({ id: "m2" })] }))).toBe(false);
    expect(expectationFor(msg)!.key).toBe("restoreDeletedMeal:m1");
    expect(expectationFor(msg)!.label).toBe("L'annulation de la suppression n'a pas été enregistrée.");
  });

  it("restoreMeal : le repas a quitté l'historique", () => {
    const msg: ClientMessage = { type: "restoreMeal", id: "m1" };
    expect(ok(msg, state({ meals: [meal()] }))).toBe(true);
    expect(ok(msg, state({ archive: [meal()] }))).toBe(false);
    expect(ok(msg, state({ archive: [meal({ id: "m2" })] }))).toBe(true);
    expect(expectationFor(msg)!.key).toBe("restoreMeal:m1");
    expect(expectationFor(msg)!.label).toBe("Le retour du repas dans la liste n'a pas été enregistré.");
  });

  it("reorderMeals : chaque repas cité a la position envoyée, les autres sont ignorés", () => {
    const msg: ClientMessage = { type: "reorderMeals", orderedIds: ["b", "a"] };
    expect(ok(msg, state({ meals: [meal({ id: "b", order: 0 }), meal({ id: "a", order: 1 })] }))).toBe(true);
    expect(ok(msg, state({ meals: [meal({ id: "a", order: 0 }), meal({ id: "b", order: 1 })] }))).toBe(false);
    expect(ok(msg, state({ meals: [meal({ id: "b", order: 0 }), meal({ id: "z", order: 7 }), meal({ id: "a", order: 1 })] }))).toBe(true);
    expect(ok(msg, state({ meals: [meal({ id: "b", order: 0 }), meal({ id: "a", order: 5 })] }))).toBe(false);
    expect(ok(msg, state())).toBe(true);
    expect(expectationFor(msg)!.key).toBe("reorderMeals");
    expect(expectationFor(msg)!.label).toBe("Le nouvel ordre des repas n'a pas été enregistré.");
  });

  it("renameList : clé et libellé", () => {
    const e = expectationFor({ type: "renameList", name: "x" })!;
    expect(e.key).toBe("renameList");
    expect(e.label).toBe("Le nom de la liste n'a pas été enregistré.");
  });
});
