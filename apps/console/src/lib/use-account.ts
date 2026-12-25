import { useMutation, useQueryClient } from '@tanstack/react-query';

import { changePassword } from './api';
import { sessionKey } from './query-keys';

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: changePassword,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: sessionKey });
    },
  });
}
