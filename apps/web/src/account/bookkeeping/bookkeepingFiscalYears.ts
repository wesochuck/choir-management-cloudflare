import { fiscalYearRange, fiscalYearRangeForDate } from "@choir/domain";
import { useQuery } from "@tanstack/react-query";

import { getBookkeepingSettings } from "../../api/bookkeeping";
import { queryKeys } from "../../api/queryKeys";

const currentCalendarYear = new Date().getUTCFullYear();

export function useBookkeepingFiscalYears() {
  const settingsQuery = useQuery({
    queryFn: getBookkeepingSettings,
    queryKey: queryKeys.organization.bookkeepingSettings,
  });

  const fiscalYearStartMonth = settingsQuery.data?.fiscalYearStartMonth ?? 1;
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentFiscalYear = fiscalYearRangeForDate(todayIso, fiscalYearStartMonth).fiscalYear;
  const startFiscalYear = settingsQuery.data?.booksStartDate
    ? fiscalYearRangeForDate(settingsQuery.data.booksStartDate, fiscalYearStartMonth).fiscalYear
    : currentCalendarYear;

  const firstYear = Math.min(startFiscalYear, currentFiscalYear);
  const years: number[] = [];
  for (let year = currentFiscalYear; year >= firstYear; year -= 1) {
    years.push(year);
  }

  const getFiscalYearOptions = (selectedYear: number): readonly number[] => {
    if (years.includes(selectedYear)) return years;
    return [...years, selectedYear].sort((a, b) => b - a);
  };

  const formatFiscalYearRange = (fiscalYear: number): string => {
    const range = fiscalYearRange(fiscalYear, fiscalYearStartMonth);
    return `${range.label} (${range.startDate} – ${range.endDate})`;
  };

  return {
    currentFiscalYear,
    fiscalYearStartMonth,
    formatFiscalYearRange,
    getFiscalYearOptions,
    isError: settingsQuery.isError,
    isPending: settingsQuery.isPending,
    settings: settingsQuery.data ?? null,
  };
}
