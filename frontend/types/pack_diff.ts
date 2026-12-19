import {
  AttachmentFormData,
  CategoryFormData,
  FinalRoundCategoryFormData,
  PackFormData,
  QuestionFormData,
} from "./pack";

// Diff between an edit draft and the pack it was copied from. Items have no stable ids, so rounds and
// categories are matched by name (unique within their parent), falling back to position for renames,
// and questions are matched by position within their category.

export type Change = "added" | "edited";

export interface QuestionDiff {
  change?: Change;
  baseline?: QuestionFormData;
}

export interface CategoryDiff {
  change?: Change;
  nameBefore?: string;
  commentBefore?: string;
  questions: QuestionDiff[];
  removedQuestions: QuestionFormData[];
}

export interface RoundDiff {
  change?: Change;
  nameBefore?: string;
  categories: CategoryDiff[];
  removedCategories: string[];
}

export interface FinalCategoryDiff {
  change?: Change;
  baseline?: FinalRoundCategoryFormData;
}

export interface PackDiff {
  nameBefore?: string;
  typeBefore?: string;
  rounds: RoundDiff[];
  removedRounds: string[];
  finalCategories: FinalCategoryDiff[];
  removedFinalCategories: string[];
  counts: { added: number; edited: number; removed: number };
}

const typeLabels: Record<string, string> = {
  regular: "Regular",
  catInBag: "Cat in bag",
  auction: "Auction",
};

// identity of an attachment: unchanged media keeps the pack's storage key in the draft
function attachmentSig(a: AttachmentFormData): string {
  if (a.kind === "existing") return `key:${a.key}`;
  if (a.kind === "file") return a.file ? `file:${a.file.name}` : "";
  return a.url ? `url:${a.url}` : "";
}

function attachmentLabel(a: AttachmentFormData): string {
  if (a.kind === "existing") return a.type;
  if (a.kind === "file") return a.file ? "new file" : "none";
  return a.url ? "link" : "none";
}

interface Field<T> {
  sig: (x: T) => string;
  show: (x: T) => string;
}

const sharedFields = {
  text: { sig: (q) => q.text, show: (q) => q.text },
  attachment: {
    sig: (q) => attachmentSig(q.attachment),
    show: (q) => attachmentLabel(q.attachment),
  },
  answers: {
    sig: (q) => JSON.stringify(q.answers),
    show: (q) => q.answers.join(" / "),
  },
  commentText: { sig: (q) => q.comment.text, show: (q) => q.comment.text },
  commentAttachment: {
    sig: (q) => attachmentSig(q.comment.attachment),
    show: (q) => attachmentLabel(q.comment.attachment),
  },
} satisfies Record<
  string,
  Field<Pick<QuestionFormData, "text" | "attachment" | "answers" | "comment">>
>;

const questionFields = {
  value: { sig: (q) => String(q.value), show: (q) => String(q.value) },
  type: { sig: (q) => q.type, show: (q) => typeLabels[q.type] ?? q.type },
  ...sharedFields,
} satisfies Record<string, Field<QuestionFormData>>;

export type QuestionField = keyof typeof questionFields;
export type FinalField = keyof typeof sharedFields | "name";

/** Published values of the fields that differ, keyed by field. Empty when nothing changed. */
export function changedQuestionFields(
  current: QuestionFormData,
  baseline: QuestionFormData
): Partial<Record<QuestionField, string>> {
  const out: Partial<Record<QuestionField, string>> = {};
  for (const [name, f] of Object.entries(questionFields) as [
    QuestionField,
    Field<QuestionFormData>,
  ][]) {
    if (f.sig(current) !== f.sig(baseline)) out[name] = f.show(baseline);
  }
  return out;
}

export function changedFinalFields(
  current: FinalRoundCategoryFormData,
  baseline: FinalRoundCategoryFormData
): Partial<Record<FinalField, string>> {
  const out: Partial<Record<FinalField, string>> = {};
  if (current.name !== baseline.name) out.name = baseline.name;
  for (const [name, f] of Object.entries(sharedFields) as [
    keyof typeof sharedFields,
    Field<FinalRoundCategoryFormData["question"]>,
  ][]) {
    if (f.sig(current.question) !== f.sig(baseline.question))
      out[name] = f.show(baseline.question);
  }
  return out;
}

/** For each current item, the index of its baseline counterpart, or -1 if it is new. */
function matchByName<T>(
  current: T[],
  baseline: T[],
  name: (x: T) => string
): number[] {
  const used = new Set<number>();
  const match = current.map((c) => {
    const i = baseline.findIndex(
      (b, bi) => !used.has(bi) && name(b) === name(c)
    );
    if (i !== -1) used.add(i);
    return i;
  });
  // an unmatched item sitting where an unmatched baseline item was is treated as a rename
  match.forEach((m, ci) => {
    if (m === -1 && ci < baseline.length && !used.has(ci)) {
      match[ci] = ci;
      used.add(ci);
    }
  });
  return match;
}

function unmatched<T>(baseline: T[], match: number[]): T[] {
  const used = new Set(match);
  return baseline.filter((_, i) => !used.has(i));
}

function diffCategory(
  current: CategoryFormData,
  baseline: CategoryFormData,
  counts: PackDiff["counts"]
): CategoryDiff {
  const questions: QuestionDiff[] = current.questions.map((q, qi) => {
    const b = baseline.questions[qi];
    if (!b) {
      counts.added++;
      return { change: "added" };
    }
    if (Object.keys(changedQuestionFields(q, b)).length > 0) {
      counts.edited++;
      return { change: "edited", baseline: b };
    }
    return { baseline: b };
  });
  const removedQuestions = baseline.questions.slice(current.questions.length);
  counts.removed += removedQuestions.length;

  const nameBefore = current.name !== baseline.name ? baseline.name : undefined;
  const commentBefore =
    current.comment !== baseline.comment ? baseline.comment : undefined;
  if (nameBefore !== undefined || commentBefore !== undefined) counts.edited++;

  const edited =
    nameBefore !== undefined ||
    commentBefore !== undefined ||
    removedQuestions.length > 0 ||
    questions.some((q) => q.change);
  return {
    change: edited ? "edited" : undefined,
    nameBefore,
    commentBefore,
    questions,
    removedQuestions,
  };
}

const addedCategory = (c: CategoryFormData): CategoryDiff => ({
  change: "added",
  questions: c.questions.map(() => ({ change: "added" })),
  removedQuestions: [],
});

export function diffPack(
  baseline: PackFormData,
  current: PackFormData
): PackDiff {
  const counts = { added: 0, edited: 0, removed: 0 };
  const diff: PackDiff = {
    rounds: [],
    removedRounds: [],
    finalCategories: [],
    removedFinalCategories: [],
    counts,
  };

  if (current.name !== baseline.name) {
    diff.nameBefore = baseline.name;
    counts.edited++;
  }
  if (current.type !== baseline.type) {
    diff.typeBefore = baseline.type;
    counts.edited++;
  }

  const roundMatch = matchByName(
    current.rounds,
    baseline.rounds,
    (r) => r.name
  );
  diff.rounds = current.rounds.map((round, ri) => {
    const b = baseline.rounds[roundMatch[ri]];
    if (!b) {
      counts.added++;
      return {
        change: "added",
        categories: round.categories.map(addedCategory),
        removedCategories: [],
      };
    }
    const catMatch = matchByName(round.categories, b.categories, (c) => c.name);
    const categories = round.categories.map((cat, ci) => {
      const bc = b.categories[catMatch[ci]];
      if (!bc) {
        counts.added++;
        return addedCategory(cat);
      }
      return diffCategory(cat, bc, counts);
    });
    const removedCategories = unmatched(b.categories, catMatch).map(
      (c) => c.name
    );
    counts.removed += removedCategories.length;

    const nameBefore = round.name !== b.name ? b.name : undefined;
    if (nameBefore !== undefined) counts.edited++;
    const edited =
      nameBefore !== undefined ||
      removedCategories.length > 0 ||
      categories.some((c) => c.change);
    return {
      change: edited ? "edited" : undefined,
      nameBefore,
      categories,
      removedCategories,
    };
  });
  diff.removedRounds = unmatched(baseline.rounds, roundMatch).map(
    (r) => r.name
  );
  counts.removed += diff.removedRounds.length;

  const finalMatch = matchByName(
    current.finalRound.categories,
    baseline.finalRound.categories,
    (c) => c.name
  );
  diff.finalCategories = current.finalRound.categories.map((cat, i) => {
    const b = baseline.finalRound.categories[finalMatch[i]];
    if (!b) {
      counts.added++;
      return { change: "added" };
    }
    if (Object.keys(changedFinalFields(cat, b)).length > 0) {
      counts.edited++;
      return { change: "edited", baseline: b };
    }
    return { baseline: b };
  });
  diff.removedFinalCategories = unmatched(
    baseline.finalRound.categories,
    finalMatch
  ).map((c) => c.name);
  counts.removed += diff.removedFinalCategories.length;

  return diff;
}
