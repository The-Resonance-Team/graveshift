// Mirrors apps/api/src/identity/dto/identity.dto.ts RegisterDto.
import { z } from 'zod';

export const registerSchema = z
  .object({
    email: z.email().transform((value) => value.trim().toLowerCase()),
    password: z.string().min(12, 'Use at least 12 characters.').max(256),
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The passwords do not match.',
  });

export type RegisterValues = z.infer<typeof registerSchema>;
