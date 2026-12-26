import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { AbandonedCheckoutStep } from "@bs/contracts";
import { Button, Field, Input, SimpleSelect, Textarea } from "@bs/ui";

/** What a store starts with when it first turns reminders on (ADR-074). */
export const RECOVERY_PRESETS: AbandonedCheckoutStep[] = [{ delayHours: 1 }, { delayHours: 24 }, { delayHours: 168 }];

const UNITS = [
  { value: "hours", label: "hours" },
  { value: "days", label: "days" },
];

/** Returns per-step delay error messages when times are duplicated or out of rising order. */
export function recoveryStepOrderErrors(steps: AbandonedCheckoutStep[]): string[] {
  const seen = new Map<number, number>();
  const errs = steps.map(() => "");
  steps.forEach((step, i) => {
    const first = seen.get(step.delayHours);
    if (first !== undefined) {
      errs[i] = `Use a different time from reminder ${first + 1}.`;
    } else {
      seen.set(step.delayHours, i);
      const prev = i > 0 ? steps[i - 1] : undefined;
      if (prev && step.delayHours < prev.delayHours) {
        errs[i] = `Send after reminder ${i} (times must be in rising order).`;
      }
    }
  });
  return errs;
}

/** Up to three reminder emails: when each goes out and what it says. Plain text only. */
export function RecoverySteps({ steps, onChange }: { steps: AbandonedCheckoutStep[]; onChange: (steps: AbandonedCheckoutStep[]) => void }) {
  const set = (i: number, patch: Partial<AbandonedCheckoutStep>) => onChange(steps.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const orderErrors = recoveryStepOrderErrors(steps);

  return (
    <div className="space-y-3">
      {steps.map((step, i) => (
        <Step
          key={i}
          index={i}
          step={step}
          orderError={orderErrors[i] ?? ""}
          onChange={(patch) => set(i, patch)}
          onRemove={steps.length > 1 ? () => onChange(steps.filter((_, n) => n !== i)) : undefined}
        />
      ))}
      {steps.length < 3 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...steps, { delayHours: Math.min(720, (steps.at(-1)?.delayHours ?? 0) + 24) }])}>
          <Plus className="mr-1.5 size-3.5" /> Add reminder
        </Button>
      ) : null}
    </div>
  );
}

function Step({
  index,
  step,
  orderError,
  onChange,
  onRemove,
}: {
  index: number;
  step: AbandonedCheckoutStep;
  orderError: string;
  onChange: (patch: Partial<AbandonedCheckoutStep>) => void;
  onRemove: (() => void) | undefined;
}) {
  const id = useId();
  const [unit, setUnit] = useState<"hours" | "days">(() => (step.delayHours % 24 === 0 ? "days" : "hours"));
  const [rawDelay, setRawDelay] = useState<string>(() => String(unit === "days" ? step.delayHours / 24 : step.delayHours));
  const [delayError, setDelayError] = useState<string>("");

  const maxForUnit = unit === "days" ? 30 : 720;
  const validateDelay = (raw: string, targetUnit: "hours" | "days") => {
    const trimmed = raw.trim();
    const limit = targetUnit === "days" ? 30 : 720;
    if (!trimmed) return "Enter a whole number.";
    const n = Number(trimmed);
    if (!Number.isInteger(n)) return "Enter a whole number.";
    if (targetUnit === "days" ? n < 1 : n < 1) return "At least 1 hour.";
    if (n > limit) return targetUnit === "days" ? "At most 30 days." : "At most 720 hours (30 days).";
    return "";
  };

  const handleDelayChange = (val: string) => {
    setRawDelay(val);
    const err = validateDelay(val, unit);
    setDelayError(err);
    if (!err) {
      const n = Number(val.trim());
      onChange({ delayHours: n * (unit === "days" ? 24 : 1) });
    }
  };

  const handleUnitChange = (nextUnit: string) => {
    const u = nextUnit === "days" ? "days" : "hours";
    setUnit(u);
    const err = validateDelay(rawDelay, u);
    setDelayError(err);
    if (!err) {
      const n = Number(rawDelay.trim());
      onChange({ delayHours: n * (u === "days" ? 24 : 1) });
    }
  };

  const subjectLen = (step.subject ?? "").length;
  const shownError = delayError || orderError;

  return (
    <fieldset className="grid gap-3 rounded-lg bg-muted/40 p-4">
      <legend className="sr-only">Reminder {index + 1}</legend>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor={`${id}-delay`} className="shrink-0 whitespace-nowrap font-medium text-foreground">
              Reminder {index + 1}: send after
            </label>
            <Input
              id={`${id}-delay`}
              type="number"
              min={1}
              max={maxForUnit}
              step={1}
              className="w-20 text-right"
              aria-invalid={Boolean(shownError) || undefined}
              aria-describedby={shownError ? `${id}-delay-err` : undefined}
              value={rawDelay}
              onChange={(e) => handleDelayChange(e.target.value)}
            />
            <SimpleSelect ariaLabel={`Reminder ${index + 1} delay unit`} value={unit} options={UNITS} onChange={handleUnitChange} />
          </div>
          {onRemove ? (
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove reminder ${index + 1}`} onClick={onRemove}>
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
        {shownError ? <p id={`${id}-delay-err`} role="alert" className="text-xs text-destructive">{shownError}</p> : null}
      </div>
      <Field id={`${id}-subject`} label="Subject" hint={subjectLen >= 120 ? `${subjectLen} / 150 characters` : undefined}>
        <Input id={`${id}-subject`} value={step.subject ?? ""} maxLength={150} placeholder="Leave empty to use our wording" onChange={(e) => onChange({ subject: e.target.value })} />
      </Field>
      <Field id={`${id}-message`} label="Message">
        <Textarea id={`${id}-message`} value={step.message ?? ""} maxLength={1000} rows={3} placeholder="Leave empty to use our wording" onChange={(e) => onChange({ message: e.target.value })} />
      </Field>
      <Field id={`${id}-code`} label="Discount code (optional)">
        <Input id={`${id}-code`} value={step.discountCode ?? ""} maxLength={60} autoComplete="off" onChange={(e) => onChange({ discountCode: e.target.value })} />
      </Field>
    </fieldset>
  );
}
