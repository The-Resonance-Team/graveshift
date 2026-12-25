import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import type { AccountProfile } from './account-schema';
import { getSession, register, signIn, signOut } from './api';
import { sessionKey } from './query-keys';

export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: getSession, retry: false });
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: signIn,
    onSuccess: (data) => queryClient.setQueryData<{ account: AccountProfile }>(sessionKey, data),
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: register,
    onSuccess: (data) => queryClient.setQueryData<{ account: AccountProfile }>(sessionKey, data),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      queryClient.clear();
      router.replace('/sign-in');
      router.refresh();
    },
  });
}
