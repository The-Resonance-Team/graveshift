// Mirrors apps/api/src/identity/dto/identity.dto.ts LoginDto.
import { z } from 'zod';

export const signInSchema = z.object({
  email: z.email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(12, 'Use at least 12 characters.').max(256),
});

export type SignInValues = z.infer<typeof signInSchema>;
