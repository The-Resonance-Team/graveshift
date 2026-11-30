'use client';

import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useState } from 'react';

export function FormPasswordInput({
  label,
  name,
  value,
  autoComplete,
  description,
  error,
  onChange,
  onBlur,
}: {
  label: string;
  name: string;
  value: string;
  autoComplete: 'current-password' | 'new-password';
  description?: string | undefined;
  error?: string | undefined;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const [isVisible, setIsVisible] = useState(false);
  return (
    <>
      <TextInput
        label={label}
        htmlName={name}
        type={isVisible ? 'text' : 'password'}
        value={value}
        autoComplete={autoComplete}
        {...(description === undefined ? {} : { description })}
        isRequired
        {...(error === undefined ? {} : { status: { type: 'error' as const, message: error } })}
        onChange={onChange}
        onBlur={onBlur}
      />
      <Button
        label={isVisible ? 'Hide password' : 'Show password'}
        variant="ghost"
        size="sm"
        type="button"
        aria-pressed={isVisible}
        onClick={() => setIsVisible((current) => !current)}
      />
    </>
  );
}
