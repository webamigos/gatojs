import {
  Suspense,
  use,
  startTransition,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { waitFor } from "@testing-library/react";
import { expect, type Mock } from "vitest";

interface SlowPagesProps<Page> {
  first: Page;
  children: (page: Page) => ReactNode;
}

export interface SlowPages<Page> {
  Pages: (props: SlowPagesProps<Page>) => ReactNode;
  arrive: (page: Page) => Promise<void>;
}

// WHY: like the Next.js router, push and refresh start a render that waits for the next page,
// so a useTransition around them stays pending until arrive.
export function slowPages<Page extends object>(router: {
  push: Mock;
  refresh?: Mock;
}): SlowPages<Page> {
  let resolvePage: (page: Page) => void = () => {};
  const nextPage = new Promise<Page>((resolve) => {
    resolvePage = resolve;
  });

  let shownPage: Page | undefined;

  function Shown({ first, children }: SlowPagesProps<Page>) {
    const [page, setPage] = useState<Page | Promise<Page>>(first);
    useLayoutEffect(() => {
      router.push.mockImplementation(() => setPage(nextPage));
      router.refresh?.mockImplementation(() =>
        startTransition(() => setPage(nextPage)),
      );
      return () => {
        router.push.mockReset();
        router.refresh?.mockReset();
      };
    }, []);
    const readyPage = page instanceof Promise ? use(page) : page;
    useLayoutEffect(() => {
      shownPage = readyPage;
    }, [readyPage]);
    return children(readyPage);
  }

  return {
    Pages: (props) => (
      <Suspense fallback="the old page has disappeared">
        <Shown {...props} />
      </Suspense>
    ),
    arrive: async (page) => {
      resolvePage(page);
      await waitFor(() => expect(shownPage).toBe(page));
    },
  };
}

const DIMMED = /(^|\s)(aria-busy:)?opacity-(?!100)\d+/;
const ALWAYS_DIMMED = /(^|\s)opacity-(?!100)\d+/;

export function isBusy(content: Element): boolean {
  return content.closest('[aria-busy="true"]') !== null;
}

export function isDimmed(content: Element): boolean {
  const pattern = isBusy(content) ? DIMMED : ALWAYS_DIMMED;
  let element: Element | null = content;
  while (element) {
    if (pattern.test(element.getAttribute("class") ?? "")) {
      return true;
    }
    element = element.parentElement;
  }
  return false;
}
