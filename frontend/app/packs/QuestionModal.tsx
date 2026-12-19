import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { QuestionFormData, QuestionType } from "@/types/pack";
import AttachmentEditor from "./AttachmentEditor";
import { changedQuestionFields } from "@/types/pack_diff";
import { PublishedHint } from "./ChangeMarks";
import { IoIosClose, IoIosArrowDown } from "react-icons/io";

const inputCls =
  "w-full h-9 px-2.5 bg-background border border-border text-on-background rounded-lg text-sm outline-none focus-ring placeholder:text-on-surface-muted transition-[border-color] duration-150";
const textareaCls =
  "w-full px-2.5 py-2 bg-background border border-border text-on-background rounded-lg text-sm outline-none focus-ring placeholder:text-on-surface-muted transition-[border-color] duration-150 resize-none overflow-hidden";
const selectCls =
  "w-full h-9 pl-2.5 pr-8 bg-background border border-border text-on-background rounded-lg text-sm outline-none focus-ring appearance-none";
const labelCls = "block text-xs font-medium text-on-surface-muted";

const autoResize = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = el.scrollHeight + "px";
};

export default function QuestionModal({
  isOpen,
  close,
  question,
  saveQuestion,
  validationError,
  readOnly = false,
  baseline,
}: {
  isOpen: boolean;
  close: () => void;
  question: QuestionFormData;
  saveQuestion: (question: QuestionFormData) => void;
  validationError?: string;
  readOnly?: boolean;
  /** the published version of this question; enables "Published: …" hints */
  baseline?: QuestionFormData;
}) {
  const [value, setValue] = useState(question.value);
  const [type, setType] = useState(question.type);
  const [text, setText] = useState(question.text);
  const [attachment, setAttachment] = useState(question.attachment);
  const [answers, setAnswers] = useState(question.answers);
  const [comment, setComment] = useState(question.comment);

  const [answerInput, setAnswerInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    setValue(question.value);
    setType(question.type);
    setText(question.text);
    setAttachment(question.attachment);
    setAnswers(question.answers);
    setComment(question.comment);

    setAnswerInput("");
    setError(null);
  }, [question]);

  useEffect(() => {
    if (!isOpen) return;
    autoResize(textRef.current);
    autoResize(commentRef.current);
  }, [isOpen, text, comment.text]);

  // live, so a hint disappears as soon as the field is put back to its published value
  const published = baseline
    ? changedQuestionFields(
        { value: Number(value), type, text, attachment, answers, comment },
        baseline
      )
    : {};

  const onSave = () => {
    const numValue = Number(value);
    if (!Number.isInteger(numValue) || numValue < 0 || numValue > 10000)
      return setError("Value must be between 0 and 10000");
    if (text.length > 1000)
      return setError("Text must be under 1000 characters");
    if (answers.length > 10) return setError("Maximum 10 answers");
    if (answers.some((a) => a.length === 0))
      return setError("Answers cannot be empty");
    if (answers.some((a) => a.length > 500))
      return setError("Each answer must be under 500 characters");
    if (comment.text.length > 1000)
      return setError("Comment text must be under 1000 characters");

    saveQuestion({
      value: numValue,
      type,
      text,
      attachment,
      answers,
      comment,
    });
    close();
  };

  const addAnswer = () => {
    if (!answerInput.trim()) return;
    if (answers.length >= 10) return;
    setAnswers((answers) => [...answers, answerInput.trim()]);
    setAnswerInput("");
  };

  return (
    <Modal isOpen={isOpen} onClose={close} closeByClickingOutside={readOnly}>
      <h3 className="text-base font-semibold text-on-surface mb-4">
        Edit question
      </h3>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex flex-col gap-3 w-52">
          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Value</span>
            <input
              className={inputCls}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="e.g. 100"
              value={value}
              onChange={(e) =>
                setValue(Number(e.target.value.replace(/[^0-9]/g, "")))
              }
              required
              readOnly={readOnly}
            />
            <PublishedHint value={published.value} />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Type</span>
            <div className="relative">
              <select
                className={selectCls}
                value={type}
                onChange={(e) => setType(e.target.value as QuestionType)}
                disabled={readOnly}
              >
                <option value="regular">Regular</option>
                <option value="catInBag">Cat in bag</option>
                <option value="auction">Auction</option>
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-on-surface-muted">
                <IoIosArrowDown size={14} />
              </div>
            </div>
            <PublishedHint value={published.type} />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Text</span>
            <textarea
              ref={textRef}
              className={textareaCls}
              placeholder="Enter question text..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              readOnly={readOnly}
            />
            <PublishedHint value={published.text} />
          </div>

          <AttachmentEditor
            attachment={attachment}
            saveAttachment={setAttachment}
            readOnly={readOnly}
          />
          <PublishedHint value={published.attachment} />
        </div>

        <div className="flex flex-col gap-3 w-52">
          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Answers</span>
            {answers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {answers.map((answer, index) => (
                  <span
                    key={index}
                    className="inline-flex items-center gap-1 px-3 py-0.5 rounded-lg bg-surface-raised text-on-surface text-xs border border-border"
                  >
                    {answer}
                    {!readOnly && (
                      <button
                        type="button"
                        className="w-4 h-4 inline-flex items-center justify-center rounded-full text-on-surface-muted hover:bg-primary hover:text-on-primary transition-colors duration-150"
                        onClick={() =>
                          setAnswers((answers) =>
                            answers.filter((_, i) => i !== index)
                          )
                        }
                      >
                        <IoIosClose size={14} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
            {!readOnly && (
              <div className="flex">
                <input
                  className="flex-1 min-w-0 h-9 px-2.5 bg-background border border-border border-r-0 text-on-background rounded-l-md text-sm outline-none focus-ring placeholder:text-on-surface-muted transition-[border-color] duration-150"
                  type="text"
                  placeholder="Add answer..."
                  value={answerInput}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  maxLength={500}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addAnswer();
                    }
                  }}
                />
                <button
                  type="button"
                  className="h-9 px-3 rounded-r-md text-sm font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-150 shrink-0"
                  onClick={addAnswer}
                >
                  Add
                </button>
              </div>
            )}
            <PublishedHint value={published.answers} />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Comment</span>
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="px-3 py-2.5 flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className={labelCls}>Text</span>
                  <textarea
                    ref={commentRef}
                    className={textareaCls}
                    placeholder="Explanation (optional)"
                    value={comment.text}
                    onChange={(e) =>
                      setComment((prev) => ({ ...prev, text: e.target.value }))
                    }
                    maxLength={1000}
                    readOnly={readOnly}
                  />
                  <PublishedHint value={published.commentText} />
                </div>
                <div className="flex flex-col gap-1">
                  <AttachmentEditor
                    attachment={comment.attachment}
                    saveAttachment={(attachment) =>
                      setComment((prev) => ({ ...prev, attachment }))
                    }
                    readOnly={readOnly}
                  />
                  <PublishedHint value={published.commentAttachment} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {!readOnly && (
        <div className="mt-2 w-0 min-w-full">
          {(validationError || error) && (
            <p className="mb-2 text-xs text-danger">
              {validationError ?? error}
            </p>
          )}
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-sm font-medium border border-border text-on-surface-muted hover:bg-surface-raised hover:text-on-surface transition-colors duration-150"
              onClick={close}
            >
              Cancel
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-sm font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-150 shrink-0"
              onClick={onSave}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
