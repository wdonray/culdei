export type ResultSectionId =
  "breakdown" | "cash-needed" | "places" | "sources";

export interface ResultSection {
  id: ResultSectionId;
  headingId: string;
  shortLabel: string;
  label: string;
}

export const RESULT_SECTIONS: ResultSection[] = [
  {
    id: "breakdown",
    headingId: "breakdown-heading",
    shortLabel: "Monthly",
    label: "Monthly cost",
  },
  {
    id: "cash-needed",
    headingId: "cash-heading",
    shortLabel: "Cash",
    label: "Cash needed",
  },
  {
    id: "places",
    headingId: "nearby-heading",
    shortLabel: "Nearby",
    label: "Nearby places",
  },
  {
    id: "sources",
    headingId: "move-heading",
    shortLabel: "Context",
    label: "Move context",
  },
];

export function sectionFromHash(hash: string): ResultSectionId | null {
  return RESULT_SECTIONS.find(({ id }) => `#${id}` === hash)?.id ?? null;
}

export function nextSection(id: ResultSectionId): ResultSection | null {
  const index = RESULT_SECTIONS.findIndex((section) => section.id === id);
  return RESULT_SECTIONS[index + 1] ?? null;
}
