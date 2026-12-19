import React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CategoryFormData } from "@/types/pack";
import { FaTrashCan } from "react-icons/fa6";
import { RiDraggable } from "react-icons/ri";
import { FiCopy } from "react-icons/fi";
import { Change } from "@/types/pack_diff";
import { ChangeDot } from "./ChangeMarks";

const iconBtnCls =
  "h-6 w-6 inline-flex items-center justify-center rounded-md text-on-surface-muted hover:bg-surface-raised hover:text-on-surface transition-colors duration-150";
const dangerIconBtnCls =
  "h-6 w-6 inline-flex items-center justify-center rounded-md text-danger hover:bg-surface-raised transition-colors duration-150";

export default function SortableCategory({
  id,
  category,
  selected,
  readOnly,
  processing,
  change,
  nameBefore,
  hideCount = false,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  id: string;
  category: CategoryFormData;
  selected: boolean;
  readOnly: boolean;
  processing: boolean;
  change?: Change;
  nameBefore?: string;
  hideCount?: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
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
      className={`group relative flex items-center gap-1.5 rounded-md cursor-pointer text-sm pl-5 py-1 ${
        isDragging ? "opacity-0" : ""
      } ${
        selected
          ? "bg-surface-raised text-primary font-medium"
          : "text-on-surface-muted hover:bg-surface-raised hover:text-on-surface"
      }`}
      onClick={onSelect}
    >
      <ChangeDot
        change={change}
        detail={nameBefore !== undefined ? `was "${nameBefore}"` : undefined}
        className="absolute left-2.5 top-1/2 -translate-y-1/2"
      />
      <span className="truncate flex-1 min-w-0">
        {category.name || <em className="opacity-50">Unnamed</em>}
      </span>
      {!hideCount && (
        <span className="shrink-0 text-[10px] font-medium px-1 rounded leading-4">
          {category.questions.length}
        </span>
      )}
      {processing && (
        <span
          className={`shrink-0 border-2 border-primary border-t-transparent rounded-full animate-spin${
            readOnly ? "" : " can-hover:group-hover:hidden"
          }`}
          style={{ width: 11, height: 11 }}
        />
      )}
      {!readOnly && (
        <div className="flex items-center gap-0.5 shrink-0 overflow-hidden transition-[max-width] duration-150 can-hover:max-w-0 group-hover:max-w-20">
          <button
            type="button"
            title="Duplicate category"
            aria-label="Duplicate category"
            className={iconBtnCls}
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
            aria-label="Reorder category"
            {...attributes}
            {...listeners}
          >
            <RiDraggable size={11} />
          </button>
          <button
            type="button"
            className={dangerIconBtnCls}
            title="Delete category"
            aria-label="Delete category"
            onClick={onDelete}
          >
            <FaTrashCan size={10} />
          </button>
        </div>
      )}
    </div>
  );
}
