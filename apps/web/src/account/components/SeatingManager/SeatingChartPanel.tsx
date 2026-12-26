import { useState } from "react";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import { SeatingImportDialog } from "./SeatingImportDialog";
import { SavedSeatingTemplates } from "./SavedSeatingTemplates";
import { AccessibleSeatingLegend, ChartList } from "./chartParts";
import { SeatingCanvasView } from "./SeatingCanvasView";
import { SeatingDialogs } from "./SeatingDialogs";
import { SeatingToolbar } from "./SeatingToolbar";
import type { SeatingManagerModel } from "./hooks";

function ChartStatusNotice({
  error,
  hasActiveDialog,
  loading,
}: {
  readonly error: string | null;
  readonly hasActiveDialog: boolean;
  readonly loading: boolean;
}) {
  if (error && !hasActiveDialog) {
    return (
      <p className="notice notice--error no-print" role="alert">
        {error}
      </p>
    );
  }
  if (loading) {
    return (
      <p className="notice notice--info no-print" role="status">
        Loading chart…
      </p>
    );
  }
  return null;
}

function seatingChartPanelFlags(
  eventIsLoaded: boolean,
  chartCount: number,
  viewMode: SeatingManagerModel["viewMode"],
) {
  const hasCharts = chartCount > 0;
  return {
    hasNoCharts: !hasCharts,
    isGridView: hasCharts && viewMode === "grid",
    isListView: eventIsLoaded && hasCharts && (viewMode === "list" || viewMode === "index"),
  };
}

export function SeatingChartPanel({
  model,
  navigate,
  canReviewRsvps,
}: {
  readonly model: SeatingManagerModel;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly canReviewRsvps: boolean;
}) {
  const { partLabel, partLabelPlural } = useOrganizationTerminology();
  const [importOpen, setImportOpen] = useState(false);
  const {
    applyChart,
    autoSuggest,
    changeEvent,
    changeFormation,
    changeNewChartRowCount,
    changeNewChartSingerCount,
    chart,
    chartDialog,
    chartName,
    charts,
    confirmState,
    copyBusy,
    copyChartId,
    copyCharts,
    copyOpen,
    copyPerformanceId,
    copySelectedChart,
    createChart,
    currentFormation,
    deleteChart,
    editingId,
    error,
    eventId,
    flushSave,
    loadCopyCharts,
    loading,
    lookupProfiles,
    lookupQuery,
    newChartRowCount,
    newChartSingerCount,
    openCreateChartDialog,
    profileBusy,
    profileDialog,
    profileForm,
    profileMessage,
    profilesById,
    renameChart,
    reorderCharts,
    requestRemoveSeat,
    resources,
    rsvpYesCount,
    saveProfile,
    saveState,
    seatingDisplayNames,
    selectChart,
    selectedSeat,
    setAttendance,
    setChartDialog,
    setChartName,
    setConfirmState,
    setCopyChartId,
    setCopyCharts,
    setCopyOpen,
    setCopyPerformanceId,
    setLookupQuery,
    setProfileDialog,
    setProfileForm,
    setSelectedSeat,
    setShowSeatNumbers,
    setShowVoiceParts,
    setViewMode,
    showSeatNumbers,
    showVoiceParts,
    unassignedProfiles,
    viewMode,
  } = model;

  if (!resources) return null;

  const hasActiveDialog = [
    chartDialog !== null,
    copyOpen,
    profileDialog !== null,
    selectedSeat !== null,
    confirmState !== null,
    importOpen,
  ].some(Boolean);
  const eventIsLoaded = model.loadedEventId === eventId && !loading;
  const { hasNoCharts, isGridView, isListView } = seatingChartPanelFlags(
    eventIsLoaded,
    charts.length,
    viewMode,
  );

  return (
    <div className="seating-chart-content">
      <SeatingToolbar
        applyChart={applyChart}
        autoSuggest={autoSuggest}
        changeEvent={(id) => {
          void changeEvent(id);
        }}
        changeFormation={changeFormation}
        chart={chart}
        charts={charts}
        defaultFormationId={resources.seating.defaultFormationId}
        deleteChart={() => {
          void deleteChart();
        }}
        editingId={editingId}
        eventId={eventId}
        events={resources.events}
        flushSave={() => {
          void flushSave();
        }}
        formations={resources.seating.formations}
        openCreateChartDialog={openCreateChartDialog}
        openImportDialog={() => {
          setImportOpen(true);
        }}
        partLabelPlural={partLabelPlural}
        reorderCharts={(delta) => {
          void reorderCharts(delta);
        }}
        saveState={saveState}
        selectChart={selectChart}
        setChartDialog={setChartDialog}
        setChartName={setChartName}
        setConfirmState={setConfirmState}
        setCopyCharts={setCopyCharts}
        setCopyOpen={setCopyOpen}
        setCopyPerformanceId={setCopyPerformanceId}
        setShowSeatNumbers={setShowSeatNumbers}
        setShowVoiceParts={setShowVoiceParts}
        setViewMode={setViewMode}
        showSeatNumbers={showSeatNumbers}
        showVoiceParts={showVoiceParts}
        viewMode={viewMode}
      />

      <ChartStatusNotice error={error} hasActiveDialog={hasActiveDialog} loading={loading} />

      <SavedSeatingTemplates
        configuration={resources.seating}
        canUse={Boolean(editingId) && !loading}
        onUse={(id) => {
          void loadCopyCharts("__templates__");
          setCopyChartId(id);
          setCopyOpen(true);
        }}
        onSaved={(seating) => {
          model.setResources((current) => (current ? { ...current, seating } : current));
        }}
      />

      {importOpen ? (
        <ImportPanel
          model={model}
          onClose={() => {
            setImportOpen(false);
          }}
        />
      ) : null}

      {hasNoCharts ? (
        <div className="empty-state no-print">
          <h2>Start a seating chart</h2>
          <p>Give this Performance a chart name to begin.</p>
          <button className="button button--primary" onClick={openCreateChartDialog} type="button">
            Create chart
          </button>
        </div>
      ) : null}
      {eventIsLoaded ? (
        <AccessibleSeatingLegend
          assignments={chart.assignments}
          profilesById={profilesById}
          showUnassigned={isGridView}
          unassignedProfiles={unassignedProfiles}
        />
      ) : null}
      {isListView ? (
        <>
          <p className="seating-mode-hint no-print">
            <span>Assign or move singers in Grid mode.</span>
            <button
              type="button"
              onClick={() => {
                setViewMode("grid");
              }}
            >
              Switch to Grid
            </button>
          </p>
          <ChartList
            chart={chart}
            displayNames={seatingDisplayNames}
            mode={viewMode === "index" ? "index" : "list"}
            profilesById={profilesById}
            showSeatNumbers={showSeatNumbers}
            showVoiceParts={showVoiceParts}
          />
        </>
      ) : null}
      {isGridView ? (
        <SeatingCanvasPanel model={model} navigate={navigate} canReviewRsvps={canReviewRsvps} />
      ) : null}

      {eventIsLoaded ? (
        <SeatingDialogs
          eligibleCount={model.eligibleProfiles.length}
          assignedIds={model.assignedIds}
          attendingIds={model.attendingIds}
          copyError={error}
          templates={resources.seating.templates}
          applyChart={applyChart}
          assignmentCandidates={unassignedProfiles}
          changeNewChartRowCount={changeNewChartRowCount}
          changeNewChartSingerCount={changeNewChartSingerCount}
          chart={chart}
          chartDialog={chartDialog}
          chartName={chartName}
          confirmState={confirmState}
          copyBusy={copyBusy}
          copyChartId={copyChartId}
          copyCharts={copyCharts}
          copyOpen={copyOpen}
          copyPerformanceId={copyPerformanceId}
          copySelectedChart={copySelectedChart}
          createChart={() => {
            void createChart();
          }}
          eventId={eventId}
          events={resources.events}
          isVoicePartLayout={currentFormation?.isVoicePartLayout ?? false}
          loadCopyCharts={(id) => {
            void loadCopyCharts(id);
          }}
          lookupProfiles={lookupProfiles}
          lookupQuery={lookupQuery}
          newChartRowCount={newChartRowCount}
          newChartSingerCount={newChartSingerCount}
          partLabel={partLabel}
          profileBusy={profileBusy}
          profileDialog={profileDialog}
          profileForm={profileForm}
          profileMessage={profileMessage}
          profilesById={profilesById}
          renameChart={renameChart}
          requestRemoveSeat={requestRemoveSeat}
          roster={resources.roster}
          rsvpYesCount={rsvpYesCount}
          saveProfile={() => {
            void saveProfile();
          }}
          selectedSeat={selectedSeat}
          setAttendance={setAttendance}
          setChartDialog={setChartDialog}
          setChartName={setChartName}
          setConfirmState={setConfirmState}
          setCopyChartId={setCopyChartId}
          setCopyOpen={setCopyOpen}
          setLookupQuery={setLookupQuery}
          setProfileDialog={setProfileDialog}
          setProfileForm={setProfileForm}
          setSelectedSeat={setSelectedSeat}
        />
      ) : null}
    </div>
  );
}

function SeatingCanvasPanel({
  model,
  navigate,
  canReviewRsvps,
}: {
  readonly model: SeatingManagerModel;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly canReviewRsvps: boolean;
}) {
  if (model.loading || model.loadedEventId !== model.eventId) return null;
  return (
    <SeatingCanvasView
      model={model}
      onReviewRsvps={
        canReviewRsvps && model.eventId
          ? () => {
              void model.flushSave().then((saved) => {
                if (saved) {
                  const href = `/admin/rsvp?eventId=${encodeURIComponent(model.eventId)}`;
                  if (navigate) navigate(href);
                  else window.location.assign(href);
                }
              });
            }
          : undefined
      }
    />
  );
}

function ImportPanel({
  model,
  onClose,
}: {
  readonly model: SeatingManagerModel;
  readonly onClose: () => void;
}) {
  const { resources, eventId, chart, charts, eligibleProfiles, importChart, setResources } = model;
  if (!resources) return null;
  const performance = resources.events.find(({ id }) => id === eventId);
  return (
    <SeatingImportDialog
      charts={charts}
      eligibleProfiles={eligibleProfiles}
      importChart={importChart}
      onClose={onClose}
      onConfigurationSaved={(seating) => {
        setResources((current) => (current ? { ...current, seating } : current));
      }}
      performanceName={performance?.title ?? "Performance"}
      resources={resources}
      venueId={chart.venueId ?? performance?.venueId ?? null}
    />
  );
}
