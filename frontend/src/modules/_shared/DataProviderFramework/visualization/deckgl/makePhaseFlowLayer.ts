import type { GridCellFluxSettings } from "@modules/3DViewer/DataProviderFramework/customDataProviderImplementations/RealizationGridCellFluxFlowProvider";
import { GridPhaseFluxFlowLayer } from "@modules/_shared/customDeckGlLayers/GridPhaseFluxFlowLayer";

import { Setting } from "../../settings/settingsDefinitions";
import type { GridCellFluxData } from "../utils/types";
import type { TransformerArgs } from "../VisualizationAssembler";

export function makePhaseFlowLayer({
    id,
    getData,
    getSetting,
}: TransformerArgs<GridCellFluxSettings, GridCellFluxData>) {
    const data = getData();
    const phases = getSetting(Setting.FLUX_PHASES_SHOWN) ?? {};
    const showWireFrame = getSetting(Setting.SHOW_GRID_LINES) ?? false;
    const numParticles = getSetting(Setting.PARTICLE_AMOUNT) ?? 500_000;
    const velocityScale = getSetting(Setting.VELOCITY_SCALE) ?? 1;

    return new GridPhaseFluxFlowLayer({
        id: id,
        data: data,
        phases: phases,
        numParticles: numParticles,
        velocityScale: velocityScale,
        debug: { wireframe: showWireFrame },
    });
}
