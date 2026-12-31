export function shownMoment(moment: string): string {
  return moment.slice(0, "YYYY-MM-DDThh:mm".length).replace("T", " ");
}
