import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };
export type FeedbackTone = keyof typeof icons;
export type Feedback = { message: string; tone: FeedbackTone };
export type ReportFeedback = (message: string, tone?: FeedbackTone) => void;

export function FeedbackNotice({ children, tone = "info", className, id, onDismiss }: {
  children: string;
  tone?: FeedbackTone;
  className?: string;
  id?: string;
  onDismiss?: () => void;
}) {
  const Icon = icons[tone];
  return <div className={`lyssna-feedback${className ? ` ${className}` : ""}`} data-tone={tone}>
    <Icon size={16} aria-hidden="true" />
    <span id={id} role={tone === "error" ? "alert" : "status"}>{children}</span>
    {onDismiss && <button type="button" aria-label="Dismiss message" onClick={onDismiss}>
      <X size={15} aria-hidden="true" />
    </button>}
  </div>;
}
