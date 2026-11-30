export function controlledRequests<T extends { input: Parameters<typeof fetch>[0] }>(
  requests: T[],
) {
  const waiters = new Set<{ count: number; resolve: () => void }>();
  function notify() {
    for (const waiter of waiters) {
      if (requests.length >= waiter.count) {
        waiters.delete(waiter);
        waiter.resolve();
      }
    }
  }
  function waitForRequests(count: number) {
    if (requests.length >= count) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(waiter);
        reject(new Error('timed out waiting for SDK request'));
      }, 1000);
      const waiter = {
        count,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      waiters.add(waiter);
    });
  }
  return { notify, waitForRequests };
}
