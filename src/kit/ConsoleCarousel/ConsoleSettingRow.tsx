import { useId, type ReactNode } from 'react';

type RowProps = {
    icon?: ReactNode;
    label: ReactNode;
    children: ReactNode;
    busy?: boolean;
};

export function ConsoleSettingRow({ icon, label, children, busy }: RowProps) {
    const id = useId();
    return <div className="console-setting" role="group" aria-labelledby={id} aria-busy={busy}>
        <span className="console-setting-label" id={id}>{icon}{label}</span>
        {children}
    </div>;
}

export function ConsoleChoices<Value extends string>({ options, value, disabled, onSelect }: {
    options: readonly { value: Value; label: string }[];
    value?: Value;
    disabled: boolean;
    onSelect: (value: Value) => void;
}) {
    return <div className="console-choices">
        {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value}
            className="playroom-press" disabled={disabled} onClick={() => onSelect(option.value)}>
            {value === option.value && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>}
            {option.label}
        </button>)}
    </div>;
}
