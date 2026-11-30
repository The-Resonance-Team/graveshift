import { z } from 'zod';

export const accountProfileSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  mustChangePassword: z.boolean(),
  organizations: z.array(
    z.object({
      orgId: z.string().min(1),
      role: z.enum(['owner', 'member']),
    }),
  ),
});

export type AccountProfile = z.infer<typeof accountProfileSchema>;
