export function scrollSelectedRowIntoView(row: HTMLElement | null) {
  // WHY: jsdom and some embedded webviews have no scrollIntoView.
  if (typeof row?.scrollIntoView === "function") {
    row.scrollIntoView({ block: "nearest" });
  }
}

export function selectedRowRef(selected: boolean) {
  return selected ? scrollSelectedRowIntoView : undefined;
}
