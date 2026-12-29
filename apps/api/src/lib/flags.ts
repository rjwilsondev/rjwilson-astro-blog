/** Page-view writes stay off unless this var is the string "true". */
export function isViewsEnabled(value: string | undefined): boolean {
  return value === "true";
}
