const OBJECTABLE_FOR_MONTHS = 6;

export function objectableSince(at: number): number {
  const now = new Date(at);
  const since = new Date(at);

  since.setUTCDate(1);
  since.setUTCMonth(since.getUTCMonth() - OBJECTABLE_FOR_MONTHS);
  since.setUTCDate(
    Math.min(
      now.getUTCDate(),
      new Date(
        Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + 1, 0)
      ).getUTCDate()
    )
  );

  return since.getTime();
}
