"use client";

import { useLayoutEffect, useRef, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/routing";

export const FILTER_ALL = "all";

export type UpdateUrlParams = (
  mutate: (params: URLSearchParams) => void,
) => void;

export interface ListUrlParams {
  update: UpdateUrlParams;
  setFilter: (key: string, value: string | null | undefined) => void;
  clear: () => void;
  isPending: boolean;
}

export function useListUrlParams(
  path: string,
  clearedHref: string = path,
): ListUrlParams {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const requestedQuery = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!isPending) {
      requestedQuery.current = null;
    }
  }, [isPending]);

  function navigate(href: string) {
    const [, query = ""] = href.split("?");
    requestedQuery.current = query;
    startTransition(() => router.push(href));
  }

  const update: UpdateUrlParams = (mutate) => {
    const params = new URLSearchParams(
      requestedQuery.current ?? searchParams.toString(),
    );
    mutate(params);
    const query = params.toString();
    navigate(query ? `${path}?${query}` : path);
  };

  return {
    update,
    setFilter: (key, value) =>
      update((params) => {
        if (value && value !== FILTER_ALL) {
          params.set(key, value);
        } else {
          params.delete(key);
        }
        params.delete("page");
      }),
    clear: () => navigate(clearedHref),
    isPending,
  };
}
