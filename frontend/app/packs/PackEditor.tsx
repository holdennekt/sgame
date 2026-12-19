"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import QuestionModal from "./QuestionModal";
import FinalRoundCategoryModal from "./FinalRoundCategoryModal";
import CategoryEditor from "./CategoryEditor";
import SortableRound from "./SortableRound";
import SortableCategory from "./SortableCategory";
import PasteCategoryModal from "./PasteCategoryModal";
import PasteJsonModal from "./PasteJsonModal";
import { toast, ToastContainer } from "react-toastify";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FaTrashCan } from "react-icons/fa6";
import { FiArrowLeft, FiCopy, FiLock } from "react-icons/fi";
import NewRoomModal from "@/components/NewRoomModal";
import { User } from "@/types/user";
import { MdContentPaste, MdOutlineContentCopy } from "react-icons/md";
import { RiDraggable } from "react-icons/ri";
import { FaGlobe, FaLock } from "react-icons/fa6";
import {
  IoIosAdd,
  IoIosArrowDown as ChevronDown,
  IoIosArrowDown as SelectArrow,
} from "react-icons/io";
import { closestCenter, DndContext, DragOverlay } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Attachment,
  AttachmentFormData,
  CategoryFormData,
  FinalRoundCategoryFormData,
  PackFormData,
  PackPreview,
  QuestionFormData,
  convertPackFormDataToRequest,
  mapPackAttachments,
  packHasPendingAttachments,
  roundHasPendingAttachments,
  categoryHasPendingAttachments,
  finalRoundCategoryHasPendingAttachments,
} from "@/types/pack";

function isFinalRoundCategoryFormData(
  obj: unknown
): obj is FinalRoundCategoryFormData {
  if (typeof obj !== "object" || obj === null) return false;
  const c = obj as Record<string, unknown>;
  return (
    typeof c.name === "string" &&
    typeof c.question === "object" &&
    c.question !== null
  );
}
import { signURL, createDraft, updateDraft, publishDraft } from "@/app/api";
import { useDraftAttachmentEvents } from "@/hooks/useDraftAttachmentEvents";
import {
  isConflictError,
  isError,
  isValidationErrors,
  ValidationError,
} from "@/middleware";
import { usePack } from "@/hooks/usePack";
import { convertDraftToFormData, PackDraft } from "@/types/pack_draft";
import { Change, diffPack } from "@/types/pack_diff";
import { ChangeDot, PublishedHint, RemovedRow } from "./ChangeMarks";

function parsePath(path: string): string[] {
  return path.split(/[.[\]]+/).filter(Boolean);
}

function formatErrorPath(path: string): string {
  return path
    .replace(/^name$/, "Pack name")
    .replace(/^type$/, "Pack type")
    .replace(
      /^finalRound\.categories\[(\d+)\]/,
      (_, i) => `Final Round, Category ${+i + 1}`
    )
    .replace(/^rounds\[(\d+)\]/, (_, i) => `Round ${+i + 1}`)
    .replace(/\.categories\[(\d+)\]/, (_, i) => `, Category ${+i + 1}`)
    .replace(/\.questions\[(\d+)\]/, (_, i) => `, Question ${+i + 1}`)
    .replace(
      /\.(name|text|type|comment|answers|value|attachment|categories|questions)$/,
      (_, f) => ` › ${f.charAt(0).toUpperCase() + f.slice(1)}`
    );
}

function stripFileFromAttachment(att: AttachmentFormData): AttachmentFormData {
  if (att.kind === "file") return { kind: "file" };
  if (att.kind === "existing") return { kind: "url", url: att.url };
  return att;
}

function serializeFinalRoundCategoryForClipboard(
  cat: FinalRoundCategoryFormData
): string {
  return JSON.stringify({
    ...cat,
    question: {
      ...cat.question,
      attachment: stripFileFromAttachment(cat.question.attachment),
      comment: {
        ...cat.question.comment,
        attachment: stripFileFromAttachment(cat.question.comment.attachment),
      },
    },
  });
}

function serializeCategoryForClipboard(category: CategoryFormData): string {
  return JSON.stringify({
    ...category,
    questions: category.questions.map((q) => ({
      ...q,
      attachment: stripFileFromAttachment(q.attachment),
      comment: {
        ...q.comment,
        attachment: stripFileFromAttachment(q.comment.attachment),
      },
    })),
  });
}

function cacheUrlMappings(
  saved: PackFormData,
  server: PackFormData,
  cache: Map<string, string>
) {
  const sync = (s: AttachmentFormData, r: AttachmentFormData) => {
    if (s.kind === "url" && s.url && r.kind === "existing")
      cache.set(s.url, r.key);
  };
  saved.rounds.forEach((round, ri) => {
    const sr = server.rounds[ri];
    if (!sr) return;
    round.categories.forEach((cat, ci) => {
      const sc = sr.categories[ci];
      if (!sc) return;
      cat.questions.forEach((q, qi) => {
        const sq = sc.questions[qi];
        if (!sq) return;
        sync(q.attachment, sq.attachment);
        sync(q.comment.attachment, sq.comment.attachment);
      });
    });
  });
  saved.finalRound.categories.forEach((cat, i) => {
    const sc = server.finalRound.categories[i];
    if (!sc) return;
    sync(cat.question.attachment, sc.question.attachment);
    sync(cat.question.comment.attachment, sc.question.comment.attachment);
  });
}

const iconBtnCls =
  "h-6 w-6 inline-flex items-center justify-center rounded-md text-on-surface-muted hover:bg-surface-raised hover:text-on-surface transition-colors duration-150";
const dangerIconBtnCls =
  "h-6 w-6 inline-flex items-center justify-center rounded-md text-danger hover:bg-surface-raised transition-colors duration-150";

type SaveStatus =
  | { type: "saving" }
  | { type: "saved"; at: Date }
  | { type: "error" }
  | null;

function SortableFinalCategoryItem({
  id,
  cat,
  readOnly,
  processing,
  change,
  onOpen,
  onDuplicate,
  onCopyJson,
  onDelete,
}: {
  id: string;
  cat: FinalRoundCategoryFormData;
  readOnly: boolean;
  processing: boolean;
  change?: Change;
  onOpen: () => void;
  onDuplicate: () => void;
  onCopyJson: () => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: readOnly });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(
          transform ? { ...transform, x: 0 } : null
        ),
        transition: transform ? transition : undefined,
      }}
      className={`group relative flex items-center gap-1.5 rounded-md cursor-pointer text-sm pl-3 py-1 text-on-surface-muted hover:bg-surface-raised hover:text-on-surface transition-colors duration-150${
        isDragging ? " opacity-50 z-50" : ""
      }`}
      onClick={onOpen}
    >
      <ChangeDot
        change={change}
        className="absolute left-0.5 top-1/2 -translate-y-1/2"
      />
      <span className="truncate flex-1 min-w-0">{cat.name}</span>
      {processing && (
        <span
          className={`shrink-0 border-2 border-primary border-t-transparent rounded-full animate-spin${
            readOnly ? "" : " can-hover:group-hover:hidden"
          }`}
          style={{ width: 11, height: 11 }}
        />
      )}
      {!readOnly && (
        <div className="flex items-center gap-0.5 shrink-0 overflow-hidden transition-[max-width] duration-150 can-hover:max-w-0 group-hover:max-w-28">
          <button
            type="button"
            className={iconBtnCls}
            title="Copy JSON"
            onClick={(e) => {
              e.stopPropagation();
              onCopyJson();
            }}
          >
            <MdOutlineContentCopy size={10} />
          </button>
          <button
            type="button"
            className={iconBtnCls}
            title="Duplicate"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate();
            }}
          >
            <FiCopy size={10} />
          </button>
          <button
            type="button"
            className={`${iconBtnCls} cursor-grab active:cursor-grabbing touch-none`}
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
          >
            <RiDraggable size={11} />
          </button>
          <button
            type="button"
            className={dangerIconBtnCls}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
          >
            <FaTrashCan size={9} />
          </button>
        </div>
      )}
    </div>
  );
}

export default function PackEditor({
  initialPack,
  readOnly = false,
  backHref,
  draftId,
  packId,
  baseline,
  hiddenContent = false,
  author,
  playPack,
}: {
  initialPack: PackFormData;
  readOnly?: boolean;
  backHref?: string;
  /** set for the owner's read-only view; shows the Edit button */
  draftId?: string;
  packId?: string;
  /** the published pack this draft edits; enables change highlighting */
  baseline?: PackFormData;
  /** non-owner view: only round and category names are known, questions are hidden */
  hiddenContent?: boolean;
  author?: User;
  /** shows a Play button that opens the new-room dialog with this pack */
  playPack?: PackPreview;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const {
    pack,
    setPack,
    sidebarRef,
    sensors,
    selectedCategory,
    selectedCategoryIndex,
    selectedRoundIndex,
    expandedRounds,
    finalRoundExpanded,
    setFinalRoundExpanded,
    addRound,
    duplicateRound,
    deleteRound,
    renameRound,
    toggleRoundExpand,
    selectCategory,
    addCategory,
    addCategoryFromJson,
    duplicateCategory,
    deleteCategory,
    addFinalRoundCategory,
    changeFinalRoundCategory,
    duplicateFinalRoundCategory,
    deleteFinalRoundCategory,
    categoryStableIds,
    activeId,
    onDragStart,
    onDragOver,
    onDragEnd,
    collisionDetection,
    onDragEndFinalRoundCategories,
  } = usePack(initialPack);

  const handleCopyJson = async (category: CategoryFormData) => {
    await navigator.clipboard.writeText(
      serializeCategoryForClipboard(category)
    );
    toast.success("Category copied to clipboard", { containerId: "editor" });
  };

  const handleCopyFinalRoundCategoryJson = async (
    cat: FinalRoundCategoryFormData
  ) => {
    await navigator.clipboard.writeText(
      serializeFinalRoundCategoryForClipboard(cat)
    );
    toast.success("Category copied to clipboard", { containerId: "editor" });
  };

  const [pasteFinalRoundModal, setPasteFinalRoundModal] = useState(false);

  const [pasteModal, setPasteModal] = useState<{ isOpen: boolean; ri: number }>(
    { isOpen: false, ri: 0 }
  );

  const openPasteModal = (ri: number) => setPasteModal({ isOpen: true, ri });

  const closePasteModal = () => setPasteModal((s) => ({ ...s, isOpen: false }));

  const [questionModal, setQuestionModal] = useState<{
    isOpen: boolean;
    question: QuestionFormData;
    saveQuestion: (q: QuestionFormData) => void;
    validationError?: string;
    baseline?: QuestionFormData;
  }>({
    isOpen: false,
    question: {
      value: 0,
      text: "",
      attachment: { kind: "file" },
      type: "regular",
      answers: [],
      comment: { text: "", attachment: { kind: "file" } },
    },
    saveQuestion: () => {},
  });

  const [finalRoundCategoryModal, setFinalRoundCategoryModal] = useState<{
    isOpen: boolean;
    category: FinalRoundCategoryFormData;
    saveCategory: (c: FinalRoundCategoryFormData) => void;
    baseline?: FinalRoundCategoryFormData;
  }>({
    isOpen: false,
    category: {
      name: "",
      question: {
        text: "",
        attachment: { kind: "file" },
        answers: [],
        comment: { text: "", attachment: { kind: "file" } },
      },
    },
    saveCategory: () => {},
  });

  const diff = useMemo(
    () => (baseline ? diffPack(baseline, pack) : undefined),
    [baseline, pack]
  );

  const [playOpen, setPlayOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [saveErrors, setSaveErrors] = useState<ValidationError[]>([]);
  const [publishErrors, setPublishErrors] = useState<ValidationError[]>([]);
  const validationErrors = saveErrors.concat(publishErrors);
  const mounted = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout>>();
  const skipNextAutosave = useRef(false);
  const uploadFileCache = useRef<Map<File, string>>(new Map());
  const uploadUrlCache = useRef<Map<string, string>>(new Map());
  const draftSaveChain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      if (draftId) setSaveStatus({ type: "saved", at: new Date() });
      return;
    }
    if (!draftId) return;
    if (skipNextAutosave.current) {
      skipNextAutosave.current = false;
      return;
    }

    autosaveTimer.current = setTimeout(() => void saveDraft(pack), 1000);
    return () => clearTimeout(autosaveTimer.current);
  }, [pack, draftId]);

  const MAX_CONFLICT_RETRIES = 2;

  const updateDraftWithRetry = (
    draftIdToSave: string,
    body: unknown,
    attempt = 0
  ): Promise<PackDraft> => {
    const run = draftSaveChain.current.then(
      () => updateDraft(draftIdToSave, body),
      () => updateDraft(draftIdToSave, body)
    );
    draftSaveChain.current = run.then(
      () => undefined,
      () => undefined
    );
    return run.catch((e: unknown) => {
      if (isConflictError(e) && attempt < MAX_CONFLICT_RETRIES) {
        return updateDraftWithRetry(draftIdToSave, body, attempt + 1);
      }
      throw e;
    });
  };

  const handleEdit = async () => {
    try {
      const { id } = await createDraft(packId);
      void queryClient.invalidateQueries({ queryKey: ["drafts"] });
      router.push(`/packs/drafts/${id}`);
    } catch (e) {
      toast.error(isError(e) ? e.error : "Failed to create draft", {
        containerId: "editor",
      });
    }
  };

  const saveDraft = async (packToSave: PackFormData) => {
    if (!draftId) return;
    setSaveStatus({ type: "saving" });
    try {
      const { request, uploads } = await convertPackFormDataToRequest(
        packToSave,
        signURL,
        uploadFileCache.current,
        uploadUrlCache.current
      );
      const newDraft = await updateDraftWithRetry(draftId, request);
      await Promise.all(uploads.map((u) => u.upload()));
      setSaveErrors([]);
      setSaveStatus({ type: "saved", at: new Date() });
      const serverFormData = convertDraftToFormData(newDraft);
      cacheUrlMappings(packToSave, serverFormData, uploadUrlCache.current);
      skipNextAutosave.current = true;
      setPack((current) => {
        if (current !== packToSave) {
          skipNextAutosave.current = false;
          return current;
        }
        return serverFormData;
      });
    } catch (e) {
      if (isValidationErrors(e)) setSaveErrors(e.errors);
      setSaveStatus({ type: "error" });
    }
  };

  const applyAttachmentEvent = (event: Attachment) => {
    skipNextAutosave.current = true;
    setPack((current) =>
      mapPackAttachments(current, (a) =>
        a.kind === "existing" && a.key === event.key
          ? {
              kind: "existing",
              key: event.key,
              url: event.url,
              type: event.type,
              status: event.status,
              error: event.error,
            }
          : a
      )
    );
  };

  useDraftAttachmentEvents(
    draftId,
    packHasPendingAttachments(pack),
    applyAttachmentEvent
  );

  const handlePublish = async () => {
    if (!draftId || packHasPendingAttachments(pack)) return;
    setIsPublishing(true);
    try {
      const { request, uploads } = await convertPackFormDataToRequest(
        pack,
        signURL,
        uploadFileCache.current,
        uploadUrlCache.current
      );
      await updateDraftWithRetry(draftId, request);
      await Promise.all(uploads.map((u) => u.upload()));
      skipNextAutosave.current = true;
      setSaveErrors([]);
    } catch (e) {
      if (isValidationErrors(e)) {
        setPublishErrors(e.errors);
        setSaveStatus({ type: "error" });
      } else {
        toast.error(isError(e) ? e.error : "Save failed", {
          containerId: "editor",
        });
      }
      setIsPublishing(false);
      return;
    }
    try {
      const { id } = await publishDraft(draftId);
      setPublishErrors([]);
      void queryClient.invalidateQueries({ queryKey: ["packs"] });
      void queryClient.invalidateQueries({ queryKey: ["drafts"] });
      router.push(`/packs/${id}`);
    } catch (e) {
      if (isValidationErrors(e)) {
        setPublishErrors(e.errors);
      } else {
        toast.error(isError(e) ? e.error : "Publish failed", {
          containerId: "editor",
        });
      }
      setIsPublishing(false);
    }
  };

  const navigateToError = ({ path, message }: ValidationError) => {
    const segments = parsePath(path);
    const [root, ...rest] = segments;

    if (root === "name" || root === "type") {
      nameInputRef.current?.focus();
      return;
    }

    if (root === "rounds") {
      const ri = parseInt(rest[0]);
      if (!expandedRounds[ri]) toggleRoundExpand(ri);

      if (rest[1] === "name") return;

      if (rest[1] === "categories") {
        const ci = parseInt(rest[2]);
        if (isNaN(ci)) return;
        selectCategory(ri, ci);
        if (rest[3] === "questions") {
          const qi = parseInt(rest[4]);
          const question = pack.rounds[ri]?.categories[ci]?.questions[qi];
          if (question) {
            const field = rest[5];
            const fieldLabel =
              typeof field === "string"
                ? field.charAt(0).toUpperCase() + field.slice(1)
                : null;
            setQuestionModal({
              isOpen: true,
              question,
              baseline: diff?.rounds[ri]?.categories[ci]?.questions[qi]?.baseline,
              validationError: fieldLabel
                ? `${fieldLabel}: ${message}`
                : message,
              saveQuestion: (q) => {
                const newPack = { ...pack };
                newPack.rounds[ri].categories[ci].questions[qi] = q;
                setPack(newPack);
                clearTimeout(autosaveTimer.current);
                void saveDraft(newPack);
              },
            });
          }
        }
      }
      return;
    }

    if (root === "finalRound" && rest[0] === "categories") {
      setFinalRoundExpanded(true);
      const i = parseInt(rest[1]);
      const cat = pack.finalRound.categories[i];
      if (cat)
        setFinalRoundCategoryModal({
          isOpen: true,
          category: cat,
          saveCategory: changeFinalRoundCategory.bind(null, i),
          baseline: diff?.finalCategories[i]?.baseline,
        });
    }
  };

  const actionButton = readOnly ? (
    <>
      {packId && (
        <button
          type="button"
          className={`w-full sm:w-auto inline-flex items-center justify-center px-3.5 py-1.5 rounded-md text-sm font-medium transition-colors duration-150 ${
            playPack
              ? "border border-border text-on-surface hover:bg-surface-raised"
              : "bg-primary text-on-primary hover:bg-primary-hover"
          }`}
          onClick={handleEdit}
        >
          Edit
        </button>
      )}
      {playPack && (
        <button
          type="button"
          className="w-full sm:w-auto inline-flex items-center justify-center px-3.5 py-1.5 rounded-md text-sm font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-150"
          onClick={() => setPlayOpen(true)}
        >
          Play
        </button>
      )}
    </>
  ) : (
    <button
      type="button"
      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-md text-sm font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed"
      onClick={handlePublish}
      disabled={isPublishing || packHasPendingAttachments(pack)}
    >
      {isPublishing && (
        <svg
          className="animate-spin h-3.5 w-3.5"
          viewBox="0 0 24 24"
          fill="none"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
          />
        </svg>
      )}
      {isPublishing ? "Publishing…" : "Publish"}
    </button>
  );

  return (
    <>
      <div className="min-h-0 h-full flex flex-col gap-3">
        <div className="flex flex-col gap-1.5 shrink-0">
          {backHref && (
            <div className="flex items-center justify-between">
              <Link
                href={backHref}
                className="flex items-center gap-1 text-sm text-on-surface-muted hover:text-on-surface transition-colors duration-150"
              >
                <FiArrowLeft size={14} />
                {readOnly ? "Packs" : "Drafts"}
              </Link>
              {!readOnly && saveStatus && (
                <span className="text-xs text-on-surface-muted">
                  {saveStatus.type === "saving" && "Saving…"}
                  {saveStatus.type === "saved" &&
                    `Saved at ${saveStatus.at.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`}
                  {saveStatus.type === "error" && (
                    <span className="text-danger">Error saving</span>
                  )}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <input
              ref={nameInputRef}
              className={`flex-1 min-w-0 text-lg font-semibold bg-transparent outline-none placeholder:text-on-surface-muted text-on-surface py-0.5 transition-[border-color] duration-150 border-b ${
                readOnly
                  ? "border-transparent cursor-default"
                  : "border-border hover:border-primary/60 focus:border-primary cursor-text"
              }`}
              type="text"
              placeholder="Pack name"
              maxLength={50}
              value={pack.name}
              onChange={(e) => setPack({ ...pack, name: e.target.value })}
              readOnly={readOnly}
            />

            <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center">
              {readOnly ? (
                <span className="h-8 px-1 inline-flex items-center justify-center gap-1.5 text-sm text-on-surface-muted capitalize">
                  {pack.type === "public" ? (
                    <FaGlobe size={12} />
                  ) : (
                    <FaLock size={12} />
                  )}
                  {pack.type}
                </span>
              ) : (
                <label className="relative h-8 px-1 inline-flex items-center justify-center gap-1.5 text-sm text-on-surface-muted hover:text-on-surface transition-colors duration-150 cursor-pointer">
                  {pack.type === "public" ? (
                    <FaGlobe size={12} />
                  ) : (
                    <FaLock size={12} />
                  )}
                  <select
                    aria-label="Pack visibility"
                    className="appearance-none bg-transparent pr-4 outline-none cursor-pointer"
                    value={pack.type}
                    onChange={(e) =>
                      setPack({
                        ...pack,
                        type: e.target.value as "public" | "private",
                      })
                    }
                  >
                    <option value="public">Public</option>
                    <option value="private">Private</option>
                  </select>
                  <SelectArrow
                    size={12}
                    className="pointer-events-none absolute right-1"
                  />
                </label>
              )}
              {actionButton}
            </div>
          </div>
          {author && (
            <p className="text-xs text-on-surface-muted">
              by{" "}
              {author.isDeleted ? (
                <span className="text-on-surface">{author.name}</span>
              ) : (
                <Link
                  className="text-on-surface hover:text-primary transition-colors duration-150"
                  href={`/user/${author.id}`}
                >
                  {author.name}
                </Link>
              )}
            </p>
          )}
          {diff && (diff.nameBefore !== undefined || diff.typeBefore) && (
            <PublishedHint
              value={[
                diff.nameBefore !== undefined && `"${diff.nameBefore}"`,
                diff.typeBefore,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          )}
        </div>

        {validationErrors.length > 0 && (
          <button
            type="button"
            className="shrink-0 w-full text-left rounded-md border border-danger/30 bg-danger/10 px-3 py-2 flex items-center gap-3 hover:bg-danger/15 transition-colors duration-150"
            onClick={() => {
              navigateToError(validationErrors[0]);
              if (!saveErrors.length) setPublishErrors((prev) => prev.slice(1));
              else setSaveErrors((prev) => prev.slice(1));
            }}
          >
            <p className="text-xs text-danger flex-1">
              <span className="font-medium">
                {formatErrorPath(validationErrors[0].path)}
              </span>
              {": "}
              {validationErrors[0].message}
            </p>
            {validationErrors.length > 1 && (
              <span className="text-xs text-danger/60 shrink-0">
                {validationErrors.length - 1} more
              </span>
            )}
          </button>
        )}

        <div className="h-px bg-border shrink-0" />

        <div className="flex-1 flex flex-col md:flex-row gap-3 min-h-0">
          <div
            ref={sidebarRef}
            className="w-full md:w-52 shrink-0 flex flex-col gap-3 min-h-0 max-h-48 md:max-h-none overflow-y-auto"
          >
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-muted">
                  Rounds
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    title="Add round"
                    className={iconBtnCls}
                    onClick={addRound}
                  >
                    <IoIosAdd size={15} />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-0.5">
                <DndContext
                  sensors={sensors}
                  collisionDetection={collisionDetection}
                  onDragStart={onDragStart}
                  onDragOver={onDragOver}
                  onDragEnd={onDragEnd}
                >
                  <SortableContext
                    items={pack.rounds.map((_, i) => `round-${i}`)}
                    strategy={verticalListSortingStrategy}
                  >
                    {pack.rounds.map((round, ri) => (
                      <SortableRound
                        key={ri}
                        id={`round-${ri}`}
                        round={round}
                        expanded={expandedRounds[ri]}
                        readOnly={readOnly}
                        processing={roundHasPendingAttachments(round)}
                        change={diff?.rounds[ri]?.change}
                        nameBefore={diff?.rounds[ri]?.nameBefore}
                        onToggleExpand={() => toggleRoundExpand(ri)}
                        onRename={(name) => renameRound(ri, name)}
                        onDuplicate={() => duplicateRound(ri)}
                        onDelete={() => deleteRound(ri)}
                      >
                        {expandedRounds[ri] && (
                          <div className="flex flex-col gap-0.5 mb-1">
                            {round.categories.length === 0 && (
                              <p className="pl-5 text-xs text-on-surface-muted py-1 italic">
                                No categories
                              </p>
                            )}
                            <SortableContext
                              items={categoryStableIds[ri] ?? []}
                              strategy={verticalListSortingStrategy}
                            >
                              {round.categories.map((cat, ci) => (
                                <SortableCategory
                                  key={categoryStableIds[ri]?.[ci] ?? ci}
                                  id={
                                    categoryStableIds[ri]?.[ci] ??
                                    `r${ri}-c${ci}`
                                  }
                                  category={cat}
                                  selected={
                                    selectedRoundIndex === ri &&
                                    selectedCategoryIndex === ci
                                  }
                                  readOnly={readOnly}
                                  processing={categoryHasPendingAttachments(
                                    cat
                                  )}
                                  change={
                                    diff?.rounds[ri]?.categories[ci]?.change
                                  }
                                  nameBefore={
                                    diff?.rounds[ri]?.categories[ci]?.nameBefore
                                  }
                                  hideCount={hiddenContent}
                                  onSelect={() => selectCategory(ri, ci)}
                                  onDuplicate={() => duplicateCategory(ri, ci)}
                                  onDelete={() => deleteCategory(ri, ci)}
                                />
                              ))}
                            </SortableContext>
                            {diff?.rounds[ri]?.removedCategories.map(
                              (name, i) => (
                                <RemovedRow
                                  key={i}
                                  label={name}
                                  className="pl-5 py-1"
                                />
                              )
                            )}
                            {!readOnly && (
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  className="pl-5 pr-1 py-1 text-xs text-on-surface-muted hover:text-primary flex items-center gap-1 transition-colors duration-150"
                                  onClick={() => addCategory(ri)}
                                >
                                  <IoIosAdd size={13} />
                                  Add category
                                </button>
                                <button
                                  type="button"
                                  className="pl-5 pr-1 py-1 text-xs text-on-surface-muted hover:text-primary flex items-center gap-1 transition-colors duration-150"
                                  onClick={() => openPasteModal(ri)}
                                >
                                  <MdContentPaste size={13} />
                                  Paste category
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </SortableRound>
                    ))}
                  </SortableContext>
                  {diff?.removedRounds.map((name, i) => (
                    <RemovedRow
                      key={i}
                      label={name}
                      className="pl-5 py-1.5 text-sm"
                    />
                  ))}
                  <DragOverlay dropAnimation={null}>
                    {activeId && !String(activeId).startsWith("round-")
                      ? (() => {
                          let cat: CategoryFormData | undefined;
                          const sid = String(activeId);
                          for (
                            let ri = 0;
                            ri < categoryStableIds.length;
                            ri++
                          ) {
                            const ci = categoryStableIds[ri].indexOf(sid);
                            if (ci !== -1) {
                              cat = pack.rounds[ri].categories[ci];
                              break;
                            }
                          }
                          return cat ? (
                            <div className="flex items-center gap-1.5 rounded-md text-sm pl-5 py-1 bg-surface-raised text-primary font-medium shadow-md opacity-90 cursor-grabbing">
                              <span className="truncate flex-1 min-w-0">
                                {cat.name || (
                                  <em className="opacity-50">Unnamed</em>
                                )}
                              </span>
                              <span className="shrink-0 text-[10px] font-medium px-1 rounded leading-4">
                                {cat.questions.length}
                              </span>
                            </div>
                          ) : null;
                        })()
                      : null}
                  </DragOverlay>
                </DndContext>
              </div>
            </div>

            <div className="h-px bg-border shrink-0" />

            <div>
              <button
                type="button"
                className="w-full flex items-center gap-1 px-1 mb-1"
                onClick={() => setFinalRoundExpanded(!finalRoundExpanded)}
              >
                <ChevronDown
                  size={12}
                  className={`text-on-surface-muted transition-transform duration-150${
                    finalRoundExpanded ? "" : " -rotate-90"
                  }`}
                />
                <span className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-muted">
                  Final Round
                </span>
              </button>

              {finalRoundExpanded && (
                <div className="flex flex-col gap-0.5">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={onDragEndFinalRoundCategories}
                  >
                    <SortableContext
                      items={pack.finalRound.categories.map((_, i) =>
                        String(i)
                      )}
                      strategy={verticalListSortingStrategy}
                    >
                      {pack.finalRound.categories.map((cat, i) => (
                        <SortableFinalCategoryItem
                          key={i}
                          id={String(i)}
                          cat={cat}
                          readOnly={readOnly}
                          processing={finalRoundCategoryHasPendingAttachments(
                            cat
                          )}
                          change={diff?.finalCategories[i]?.change}
                          onOpen={() =>
                            !hiddenContent &&
                            setFinalRoundCategoryModal({
                              isOpen: true,
                              category: cat,
                              saveCategory: changeFinalRoundCategory.bind(
                                null,
                                i
                              ),
                              baseline: diff?.finalCategories[i]?.baseline,
                            })
                          }
                          onDuplicate={() => duplicateFinalRoundCategory(i)}
                          onCopyJson={() =>
                            handleCopyFinalRoundCategoryJson(cat)
                          }
                          onDelete={() => deleteFinalRoundCategory(i)}
                        />
                      ))}
                    </SortableContext>
                  </DndContext>
                  {diff?.removedFinalCategories.map((name, i) => (
                    <RemovedRow key={i} label={name} className="pl-3 py-1" />
                  ))}

                  {!readOnly && (
                    <div className="flex flex-col">
                      <button
                        type="button"
                        className="pl-3 pr-1 py-1 text-xs text-on-surface-muted hover:text-primary flex items-center gap-1 transition-colors duration-150"
                        onClick={() =>
                          setFinalRoundCategoryModal({
                            isOpen: true,
                            category: {
                              name: "",
                              question: {
                                text: "",
                                attachment: { kind: "file" },
                                answers: [],
                                comment: {
                                  text: "",
                                  attachment: { kind: "file" },
                                },
                              },
                            },
                            saveCategory: addFinalRoundCategory,
                          })
                        }
                      >
                        <IoIosAdd size={13} />
                        Add category
                      </button>
                      <button
                        type="button"
                        className="pl-3 pr-1 py-1 text-xs text-on-surface-muted hover:text-primary flex items-center gap-1 transition-colors duration-150"
                        onClick={() => setPasteFinalRoundModal(true)}
                      >
                        <MdContentPaste size={13} />
                        Paste category
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="h-px md:h-auto md:w-px self-stretch bg-border" />

          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto">
            {hiddenContent ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-on-surface-muted select-none text-center px-4">
                <FiLock size={18} />
                <p className="text-sm">
                  Questions stay hidden until they are played
                </p>
              </div>
            ) : !selectedCategory ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-on-surface-muted select-none">
                <p className="text-sm">Select a category from the sidebar</p>
                {!readOnly && pack.rounds.length === 0 && (
                  <button
                    type="button"
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-sm font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-150"
                    onClick={addRound}
                  >
                    <IoIosAdd size={16} /> Add first round
                  </button>
                )}
              </div>
            ) : (
              <CategoryEditor
                key={`${selectedRoundIndex}-${selectedCategoryIndex}`}
                roundIndex={selectedRoundIndex}
                categoryIndex={selectedCategoryIndex}
                category={selectedCategory}
                setPack={setPack}
                setQuestionModal={setQuestionModal}
                onCopyJson={() => handleCopyJson(selectedCategory)}
                readOnly={readOnly}
                diff={
                  diff?.rounds[selectedRoundIndex]?.categories[
                    selectedCategoryIndex
                  ]
                }
              />
            )}
          </div>
        </div>
      </div>

      <QuestionModal
        isOpen={questionModal.isOpen}
        close={() => setQuestionModal((prev) => ({ ...prev, isOpen: false }))}
        question={questionModal.question}
        saveQuestion={questionModal.saveQuestion}
        validationError={questionModal.validationError}
        readOnly={readOnly}
        baseline={questionModal.baseline}
      />
      <FinalRoundCategoryModal
        isOpen={finalRoundCategoryModal.isOpen}
        close={() =>
          setFinalRoundCategoryModal((prev) => ({ ...prev, isOpen: false }))
        }
        category={finalRoundCategoryModal.category}
        saveCategory={finalRoundCategoryModal.saveCategory}
        readOnly={readOnly}
        baseline={finalRoundCategoryModal.baseline}
      />
      <PasteCategoryModal
        isOpen={pasteModal.isOpen}
        close={closePasteModal}
        onInsert={(category) => {
          addCategoryFromJson(pasteModal.ri, category);
          closePasteModal();
        }}
      />
      <PasteJsonModal
        isOpen={pasteFinalRoundModal}
        close={() => setPasteFinalRoundModal(false)}
        title="Paste final round category JSON"
        validate={(obj) => (isFinalRoundCategoryFormData(obj) ? obj : null)}
        onInsert={(cat) => {
          addFinalRoundCategory(cat);
          setPasteFinalRoundModal(false);
        }}
      />
      {playPack && (
        <NewRoomModal
          isOpen={playOpen}
          close={() => setPlayOpen(false)}
          fixedPack={playPack}
        />
      )}
      <ToastContainer
        containerId="editor"
        position="bottom-left"
        theme="colored"
      />
    </>
  );
}
