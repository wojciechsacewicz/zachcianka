import { type Language, translate } from "@/lib/i18n";
import "./controls.css";

export function PrioritySlider({
  value,
  onChange,
  language,
}: {
  value: number;
  onChange: (level: number) => void;
  language: Language;
}) {
  const t = translate(language);
  const labels = [t("low"), t("medium"), t("high")];
  return (
    <label className="field importance-field">
      <span>{t("priority")}</span>
      <div className="priority-control">
        <span
          className="priority-knob"
          style={{ transform: `translateX(${(value - 1) * 100}%)` }}
        />
        {labels.map((label, index) => (
          <span
            key={label}
            aria-hidden="true"
            className={index + 1 === value ? "active" : undefined}
          >
            {label}
          </span>
        ))}
        <input
          type="range"
          min={1}
          max={3}
          step={1}
          value={value}
          aria-label={t("priority")}
          aria-valuetext={labels[value - 1]}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      </div>
    </label>
  );
}
