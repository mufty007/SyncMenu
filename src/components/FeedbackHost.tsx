import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useFeedback } from "../lib/feedback";

export default function FeedbackHost() {
  const { toast, question } = useFeedback();
  const dialog = useRef<HTMLDialogElement>(null);
  const answered = useRef(false);

  useEffect(() => {
    if (!question) return;
    answered.current = false;
    // showModal traps focus, closes on Escape and gives focus back afterwards.
    dialog.current?.showModal();
  }, [question]);

  function answer(yes: boolean) {
    if (answered.current) return;
    answered.current = true;
    dialog.current?.close();
    question?.answer(yes);
  }

  // Outside the page, which goes quiet while a side panel is open.
  return createPortal(
    <>
      {question && (
        <dialog
          ref={dialog}
          aria-labelledby="confirm-title"
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-ink shadow-xl backdrop:bg-ink/50"
          onClose={() => answer(false)}
          onClick={(e) => e.target === e.currentTarget && answer(false)}
        >
          <h2 id="confirm-title" className="text-xl font-medium tracking-[-0.03em]">{question.title}</h2>
          {question.body && <p className="mt-2 text-sm leading-relaxed text-smoke">{question.body}</p>}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus className="btn-secondary" onClick={() => answer(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={question.danger ? "btn-secondary border-alert/40 text-alert" : "btn-primary"}
              onClick={() => answer(true)}
            >
              {question.action}
            </button>
          </div>
        </dialog>
      )}
      {toast && (
        <div
          key={toast.id}
          role={toast.bad ? "alert" : "status"}
          className={`pointer-events-none fixed bottom-24 left-1/2 z-[70] w-max max-w-[90vw] -translate-x-1/2 rounded-2xl px-5 py-3 text-sm font-medium text-white shadow-lg md:bottom-8 ${toast.bad ? "bg-alert" : "bg-ink"}`}
        >
          {toast.text}
        </div>
      )}
    </>,
    document.body
  );
}
