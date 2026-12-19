export type SeatingKeyMap = Readonly<Record<string, string>>;

export interface SeatingLayoutState {
  readonly assignments: Record<string, string>;
  readonly rowCounts: number[];
  readonly sectionSuggestions: Record<string, string>;
}

function remapKeys(
  values: SeatingKeyMap,
  remap: (rowIndex: number, seatIndex: number) => [number, number] | null,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    const [rowText, seatText] = key.split("-");
    const rowIndex = Number(rowText);
    const seatIndex = Number(seatText);
    if (!Number.isInteger(rowIndex) || !Number.isInteger(seatIndex)) continue;
    const mapped = remap(rowIndex, seatIndex);
    if (mapped) next[`${String(mapped[0])}-${String(mapped[1])}`] = value;
  }
  return next;
}

function withMaps(
  rowCounts: readonly number[],
  assignments: SeatingKeyMap,
  sectionSuggestions: SeatingKeyMap,
): SeatingLayoutState {
  return {
    assignments: { ...assignments },
    rowCounts: [...rowCounts],
    sectionSuggestions: { ...sectionSuggestions },
  };
}

export function addRow(
  current: SeatingLayoutState,
  position: "front" | "back",
  seatCount?: number,
): SeatingLayoutState {
  const edgeRowCount =
    position === "back" ? current.rowCounts[current.rowCounts.length - 1] : current.rowCounts[0];
  const resolvedSeatCount = seatCount ?? edgeRowCount ?? 10;
  if (!Number.isInteger(resolvedSeatCount) || resolvedSeatCount < 1) return current;
  if (position === "back") {
    return withMaps(
      [...current.rowCounts, resolvedSeatCount],
      current.assignments,
      current.sectionSuggestions,
    );
  }

  return withMaps(
    [resolvedSeatCount, ...current.rowCounts],
    remapKeys(current.assignments, (rowIndex, seatIndex) => [rowIndex + 1, seatIndex]),
    remapKeys(current.sectionSuggestions, (rowIndex, seatIndex) => [rowIndex + 1, seatIndex]),
  );
}

export function addSeat(current: SeatingLayoutState, rowIndex: number): SeatingLayoutState {
  if (rowIndex < 0 || rowIndex >= current.rowCounts.length) return current;
  const rowCounts = [...current.rowCounts];
  rowCounts[rowIndex] = (rowCounts[rowIndex] ?? 0) + 1;
  return withMaps(rowCounts, current.assignments, current.sectionSuggestions);
}

export function clearSeatAssignment(
  current: SeatingLayoutState,
  rowIndex: number,
  seatIndex: number,
): SeatingLayoutState {
  const existingCount = current.rowCounts[rowIndex] ?? 0;
  if (
    rowIndex < 0 ||
    rowIndex >= current.rowCounts.length ||
    seatIndex < 0 ||
    seatIndex >= existingCount
  ) {
    return current;
  }

  const key = `${String(rowIndex)}-${String(seatIndex)}`;
  if (!current.assignments[key]) return current;
  return withMaps(
    current.rowCounts,
    Object.fromEntries(
      Object.entries(current.assignments).filter(([candidateKey]) => candidateKey !== key),
    ),
    current.sectionSuggestions,
  );
}

export function removeSeat(
  current: SeatingLayoutState,
  rowIndex: number,
  seatIndex: number,
): SeatingLayoutState {
  const existingCount = current.rowCounts[rowIndex] ?? 0;
  if (rowIndex < 0 || rowIndex >= current.rowCounts.length || seatIndex < 0) return current;
  if (existingCount <= 1 || seatIndex >= existingCount) return current;

  const rowCounts = [...current.rowCounts];
  rowCounts[rowIndex] = existingCount - 1;
  const shift = (candidateRow: number, candidateSeat: number): [number, number] | null => {
    if (candidateRow !== rowIndex) return [candidateRow, candidateSeat];
    if (candidateSeat === seatIndex) return null;
    return [candidateRow, candidateSeat > seatIndex ? candidateSeat - 1 : candidateSeat];
  };
  return withMaps(
    rowCounts,
    remapKeys(current.assignments, shift),
    remapKeys(current.sectionSuggestions, shift),
  );
}

export function removeRow(current: SeatingLayoutState, rowIndex: number): SeatingLayoutState {
  if (current.rowCounts.length <= 1 || rowIndex < 0 || rowIndex >= current.rowCounts.length) {
    return current;
  }
  const rowCounts = current.rowCounts.filter((_count, index) => index !== rowIndex);
  const shift = (candidateRow: number, seatIndex: number): [number, number] | null => {
    if (candidateRow === rowIndex) return null;
    return [candidateRow > rowIndex ? candidateRow - 1 : candidateRow, seatIndex];
  };
  return withMaps(
    rowCounts,
    remapKeys(current.assignments, shift),
    remapKeys(current.sectionSuggestions, shift),
  );
}

export function moveAssignment(
  assignments: SeatingKeyMap,
  sourceSeatKey: string,
  targetSeatKey: string,
  profileId?: string,
): Record<string, string> {
  const sourceProfileId = profileId ?? assignments[sourceSeatKey];
  if (!sourceProfileId) return { ...assignments };

  const targetProfileId = assignments[targetSeatKey];
  if (profileId === undefined && targetProfileId) {
    return swapAssignments(assignments, sourceSeatKey, targetSeatKey);
  }
  const next = Object.fromEntries(
    Object.entries(assignments).filter(([key, value]) => {
      if (key === sourceSeatKey && sourceSeatKey !== targetSeatKey) return false;
      if (key !== sourceSeatKey && value === sourceProfileId) return false;
      return true;
    }),
  );
  if (sourceSeatKey !== targetSeatKey) {
    if (targetProfileId && profileId === undefined) next[sourceSeatKey] = targetProfileId;
  }
  next[targetSeatKey] = sourceProfileId;
  return next;
}

export function swapAssignments(
  assignments: SeatingKeyMap,
  firstSeatKey: string,
  secondSeatKey: string,
): Record<string, string> {
  if (firstSeatKey === secondSeatKey) return { ...assignments };
  const firstProfileId = assignments[firstSeatKey];
  const secondProfileId = assignments[secondSeatKey];
  if (!firstProfileId || !secondProfileId) return { ...assignments };

  const next = Object.fromEntries(
    Object.entries(assignments).filter(
      ([key, profileId]) =>
        key !== firstSeatKey &&
        key !== secondSeatKey &&
        profileId !== firstProfileId &&
        profileId !== secondProfileId,
    ),
  );
  next[firstSeatKey] = secondProfileId;
  next[secondSeatKey] = firstProfileId;
  return next;
}

export function unassignProfile(
  assignments: SeatingKeyMap,
  profileId: string,
): Record<string, string> {
  return Object.fromEntries(Object.entries(assignments).filter(([, value]) => value !== profileId));
}
