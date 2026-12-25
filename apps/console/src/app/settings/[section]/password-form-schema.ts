// Mirrors apps/api/src/identity/dto/identity.dto.ts ChangePasswordDto.
import { z } from 'zod';

export const passwordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: z.string().min(12, 'Use at least 12 characters.').max(256),
    confirmPassword: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The passwords do not match.',
  });

export type PasswordFormValues = z.infer<typeof passwordFormSchema>;
