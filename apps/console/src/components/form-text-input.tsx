import { TextInput } from '@astryxdesign/core/TextInput';

export function FormTextInput({
  label,
  name,
  value,
  description,
  error,
  inputMode,
  autoComplete,
  onChange,
  onBlur,
}: {
  label: string;
  name: string;
  value: string;
  description?: string | undefined;
  error?: string | undefined;
  inputMode?: 'text' | 'numeric' | undefined;
  autoComplete?: string | undefined;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  return (
    <TextInput
      label={label}
      htmlName={name}
      value={value}
      {...(description === undefined ? {} : { description })}
      {...(inputMode === undefined ? {} : { inputMode })}
      {...(autoComplete === undefined ? {} : { autoComplete })}
      autoCapitalize="none"
      hasAutoCorrect={false}
      hasSpellCheck={false}
      isRequired
      {...(error === undefined ? {} : { status: { type: 'error' as const, message: error } })}
      onChange={onChange}
      onBlur={onBlur}
    />
  );
}
