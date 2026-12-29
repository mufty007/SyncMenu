import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

/** A text box that saves when you leave it or press Enter, not on every key. */
export default function BlurInput({
  value,
  onSave,
  ...props
}: { value: string; onSave: (value: string) => void } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "defaultValue" | "onChange" | "onBlur" | "onKeyDown"
>) {
  const [text, setText] = useState(value);
  const canceled = useRef(false);
  useEffect(() => setText(value), [value]);
  return (
    <input
      {...props}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          canceled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const keep = canceled.current || (props.required && !text.trim());
        canceled.current = false;
        if (keep) return setText(value);
        if (text !== value) onSave(text);
      }}
    />
  );
}
