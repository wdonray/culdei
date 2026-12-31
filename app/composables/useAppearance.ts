export type Appearance = "automatic" | "light" | "dark";

export function isAppearance(value: unknown): value is Appearance {
  return value === "automatic" || value === "light" || value === "dark";
}

export function applyAppearance(appearance: Appearance): void {
  if (!import.meta.client) return;
  if (appearance === "automatic") {
    document.documentElement.removeAttribute("data-appearance");
  } else {
    document.documentElement.dataset.appearance = appearance;
  }
}
