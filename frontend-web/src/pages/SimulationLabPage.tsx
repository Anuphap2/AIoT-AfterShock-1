import { SeismicMap, type MapClickMode } from '../components/SeismicMap';
import {
  SimulationBanner,
  SimulationParamsPanel,
  SimulationScenarioStrip,
  SimulationTimelineBar,
} from '../components/SimulationBar';
import type { SimulatedAftershock } from '../lib/aftershockSim';
import type { PredictionResult, SimulationFormValues } from '../types';

export function SimulationLabPage({
  simValues,
  validationErrors,
  prediction,
  userLat,
  userLon,
  locationLabel,
  mapClickMode,
  busy,
  simulatedAftershocks,
  activeSimAftershockId,
  timelinePlaying,
  onChangeClickMode,
  onChangeValues,
  onRun,
  onExitSimulation,
  onPickSimEpicenter,
  onChangeUserLocation,
  onGenerateAftershocks,
  onToggleTimeline,
  onSelectSimAftershock,
  onClearAftershocks,
}: {
  simValues: SimulationFormValues;
  validationErrors: string[];
  prediction: PredictionResult | null;
  userLat: number;
  userLon: number;
  locationLabel: string;
  mapClickMode: MapClickMode;
  busy: boolean;
  simulatedAftershocks: SimulatedAftershock[];
  activeSimAftershockId: string | null;
  timelinePlaying: boolean;
  onChangeClickMode: (m: MapClickMode) => void;
  onChangeValues: (v: SimulationFormValues) => void;
  onRun: () => void;
  onExitSimulation: () => void;
  onPickSimEpicenter: (lat: number, lon: number) => void;
  onChangeUserLocation: (lat: number, lon: number, label?: string) => void;
  onGenerateAftershocks: () => void;
  onToggleTimeline: () => void;
  onSelectSimAftershock: (item: SimulatedAftershock) => void;
  onClearAftershocks: () => void;
}) {
  return (
    <div className="space-y-4">
      <SimulationBanner onExitSimulation={onExitSimulation} />

      <SimulationScenarioStrip
        values={simValues}
        onSelectPreset={(preset) => onChangeValues(preset)}
        onStartPickEpicenter={() => onChangeClickMode('pick-epicenter')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-5 items-stretch">
        <div className="min-w-0">
          <SeismicMap
            quakes={[]}
            selectedQuakeId={null}
            prediction={prediction?.mode === 'simulation' ? prediction : null}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            clickMode={mapClickMode}
            simulatedAftershocks={simulatedAftershocks}
            activeSimAftershockId={activeSimAftershockId}
            onChangeClickMode={onChangeClickMode}
            onSelectQuake={() => {}}
            onChangeUserLocation={onChangeUserLocation}
            onPickSimEpicenter={onPickSimEpicenter}
          />
        </div>

        <div className="min-w-0">
          <SimulationParamsPanel
            values={simValues}
            validationErrors={validationErrors}
            busy={busy}
            onChange={onChangeValues}
            onRun={onRun}
          />
        </div>
      </div>

      <SimulationTimelineBar
        values={simValues}
        busy={busy}
        validationErrors={validationErrors}
        simulatedAftershocks={simulatedAftershocks}
        activeSimAftershockId={activeSimAftershockId}
        timelinePlaying={timelinePlaying}
        onChange={onChangeValues}
        onRun={onRun}
        onGenerateAftershocks={onGenerateAftershocks}
        onToggleTimeline={onToggleTimeline}
        onSelectSimAftershock={onSelectSimAftershock}
        onClearAftershocks={onClearAftershocks}
      />
    </div>
  );
}
