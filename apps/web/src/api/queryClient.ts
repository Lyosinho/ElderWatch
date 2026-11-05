import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

/** Cliente do React Query: dados ficam frescos por pouco tempo; o SSE avisa das mudanças. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return failureCount < 3;
        },
      },
      mutations: { retry: false },
    },
  });
}
