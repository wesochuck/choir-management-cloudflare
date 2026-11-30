import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      mutations: {
        retry: false,
      },
      queries: {
        retry: false,
      },
    },
  });
}

export function createQueryClientWrapper(client?: QueryClient) {
  const queryClient = client ?? createTestQueryClient();
  return function QueryClientTestWrapper({ children }: { readonly children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

export function renderWithQueryClient(
  ui: ReactElement,
  options?: {
    readonly client?: QueryClient | undefined;
    readonly renderOptions?: Omit<RenderOptions, "wrapper"> | undefined;
  },
): RenderResult & { readonly queryClient: QueryClient } {
  const queryClient = options?.client ?? createTestQueryClient();
  const wrapper = createQueryClientWrapper(queryClient);
  const result = render(ui, { ...options?.renderOptions, wrapper });
  return { ...result, queryClient };
}
