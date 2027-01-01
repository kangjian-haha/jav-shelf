interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  id?: string;
}

export function Switch({ checked, onChange, label, ariaLabel, title, disabled = false, id }: SwitchProps) {
  return (
    <label className={`ui-switch-label ${disabled ? 'is-disabled' : ''}`} htmlFor={id} title={title}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        className={`ui-switch ${checked ? 'is-checked' : ''}`}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
      >
        <span className="ui-switch-thumb" />
      </button>
      {label && <span>{label}</span>}
    </label>
  );
}
