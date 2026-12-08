import type {
    CompositeLayerProps,
    DefaultProps,
    Layer,
    LayerContext,
    LayersList,
    UpdateParameters,
} from "@deck.gl/core";
import { CompositeLayer } from "@deck.gl/core";
import { range } from "lodash-es";

import { cross, fromArray, length, subtract } from "@lib/utils/vec3";

import { PHASE_COLORS_RGB } from "../constants/colors";
import type { FluxPhasesShown } from "../DataProviderFramework/settings/implementations/FluxPhasesShownSetting";
import type { GridCellFluxData, GridCellFluxPhaseFlux } from "../DataProviderFramework/visualization/utils/types";
import { PhaseEnum, type Direction, type Phase } from "../types/grid";

import { AnimatedParticleLayer } from "./AnimatedParticleLayer";
import { FACE_VELOCITY_VECTOR } from "./AnimatedParticleLayer/constants";
import { GridCellLayer } from "./AnimatedParticleLayer/GridCellLayer";
import { type FaceData, type GridCell } from "./AnimatedParticleLayer/types";
import { makeFaceData, mapFaceData } from "./AnimatedParticleLayer/utils";

export enum SubLayerId {
    CELL_CENTERS = "cellCenters",
    PARTICLES = "particles",

    WATER_VELOCITY = "waterVelocity",
    OIL_VELOCITY = "oilVelocity",
    GAS_VELOCITY = "gasVelocity",
}

export type GridPhaseFluxFlowLayerProps = CompositeLayerProps & {
    data: GridCellFluxData | null;
    phases: FluxPhasesShown;
    velocityScale: number;
    numParticles: number;
    debug?: {
        wireframe?: boolean;
        indices?: boolean;
    };
};

const DIRECTION_TO_FLUX_KEY_MAP: Record<Direction, keyof GridCellFluxPhaseFlux> = {
    i: "iFaceFlux",
    j: "jFaceFlux",
    k: "kFaceFlux",
};

const I_PLUS_FACE_CORNERS: readonly number[] = [1, 3, 5, 7];
const I_MINUS_FACE_CORNERS: readonly number[] = [0, 2, 4, 6];

const J_PLUS_FACE_CORNERS: readonly number[] = [2, 3, 6, 7];
const J_MINUS_FACE_CORNERS: readonly number[] = [0, 1, 4, 5];

const K_PLUS_FACE_CORNERS: readonly number[] = [0, 1, 2, 3]; // base ring -- "K+" = into the layer below
const K_MINUS_FACE_CORNERS: readonly number[] = [4, 5, 6, 7]; // base ring -- "K-" = into the layer above

export class GridPhaseFluxFlowLayer extends CompositeLayer<GridPhaseFluxFlowLayerProps> {
    static defaultProps: DefaultProps<GridPhaseFluxFlowLayerProps> = {
        velocityScale: AnimatedParticleLayer.defaultProps.velocityScale,
        numParticles: AnimatedParticleLayer.defaultProps.numParticles,
    };

    declare state: {
        cellData: GridCell[];
        velocityDomain: [number, number];
        phaseVelocities: Record<Phase, FaceData<number[]>[]>;
    };

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    initializeState(context: LayerContext): void {
        this.computeCellData();
    }

    updateState({
        changeFlags,
    }: UpdateParameters<Layer<GridPhaseFluxFlowLayerProps & Required<CompositeLayerProps>>>): void {
        if (changeFlags.dataChanged) {
            this.computeCellData();
        }
    }

    computeCellData() {
        if (!this.props.data) {
            this.setState({
                cellData: [],
                velocityDomain: [Infinity, -Infinity],
                phaseVelocities: { oil: [], gas: [], water: [] },
            });
            return;
        }

        const { nx, ny, activeUint8Arr, cellCornersFloat32Arr, phaseFlux } = this.props.data;

        const cellData: Partial<GridCell>[] = [];
        const velocityDomain: [number, number] = [Infinity, -Infinity];
        const phaseVelocities: Record<Phase, FaceData<number[]>[]> = { oil: [], gas: [], water: [] };

        for (let cellIndex = 0; cellIndex < nx * ny; cellIndex++) {
            // TODO: Handle inactive cells more properly. The main issue is just figuring out the correct neighbor index
            // Inactive cells have been excluded from the simulation, and can be ignored
            // if (!activeUint8Arr[cellIndex]) {
            //     continue;
            // }

            const cellNeighborIndices = getCellNeighborIndices(cellIndex, nx, ny, this.props.data.k, activeUint8Arr);

            const faceCorners = getCellFaces(cellCornersFloat32Arr, cellIndex);

            for (const phase of Object.values(PhaseEnum)) {
                if (!activeUint8Arr[cellIndex]) {
                    phaseVelocities[phase].push(makeFaceData([0, 0, 0]));
                } else {
                    const faceFluxes: FaceData<number> = {
                        I: getFlux(phaseFlux, phase, "i", cellIndex),
                        J: getFlux(phaseFlux, phase, "j", cellIndex),
                        K: 0,
                        // ! Positive values flows **inwards**, so we flip these
                        "-I": getFlux(phaseFlux, phase, "i", cellNeighborIndices["-I"]) * -1,
                        "-J": getFlux(phaseFlux, phase, "j", cellNeighborIndices["-J"]) * -1,
                        "-K": 0,
                    };

                    const faceVelocities = mapFaceData(faceFluxes, (flux, face) => {
                        const corners = faceCorners[face];
                        const faceArea = computeFaceArea(corners);

                        const velocityMagnitude = flux / faceArea;

                        if (Math.abs(velocityMagnitude) < velocityDomain[0]) {
                            velocityDomain[0] = Math.abs(velocityMagnitude);
                        }
                        if (Math.abs(velocityMagnitude) > velocityDomain[1]) {
                            velocityDomain[1] = Math.abs(velocityMagnitude);
                        }

                        // TODO: The velocities are just the local u/v/w speeds; when assuming uniform cells, the vector is only ever one component...
                        return FACE_VELOCITY_VECTOR[face].map((c) => c * velocityMagnitude);
                    });

                    phaseVelocities[phase].push(faceVelocities);
                }
            }

            cellData.push({
                corners: getCellCorners(cellCornersFloat32Arr, cellIndex),
                neighborIndices: cellNeighborIndices,
            });
        }

        this.setState({
            cellData,
            phaseVelocities,
            velocityDomain,
        });
    }

    renderLayers(): Layer | null | LayersList {
        const visiblePhases = Object.entries(this.props.phases)
            .filter(([, v]) => v)
            .map(([k]) => k as Phase);

        const particlesPerPhase = visiblePhases.length ? Math.floor(this.props.numParticles / visiblePhases.length) : 0;

        return [
            ...Object.values(PhaseEnum).map(
                (phase) =>
                    new AnimatedParticleLayer({
                        ...this.getSubLayerProps({ id: `particles-${phase}` }),
                        data: this.state.cellData,

                        numParticles: particlesPerPhase,
                        velocityScale: this.props.velocityScale,
                        maxAge: 5,
                        size: 12,
                        flat: true, // Cells are generally thin, so flat looks better

                        color: PHASE_COLORS_RGB[phase],
                        velocityDomain: this.state.velocityDomain,
                        pickable: false,

                        paused: !visiblePhases.includes(phase),
                        visible: visiblePhases.includes(phase),
                        getFaceVelocities: (d, { index }) => this.state.phaseVelocities[phase][index],

                        updateTriggers: {
                            getFaceVelocities: this.state.phaseVelocities[phase],
                        },
                    }),
            ),

            new GridCellLayer({
                ...this.getSubLayerProps({ id: "cell-visualizer" }),
                data: this.state.cellData,
                showCellWireFrame: this.props.debug?.wireframe,
                showCellIndex: this.props.debug?.indices,
                showNeighborIndices: this.props.debug?.indices,
            }),
        ];
    }
}

function getCellFaces(cellCornersFloat32Arr: Float32Array, cellIndex: number): FaceData<number[][]> {
    return {
        I: I_PLUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
        "-I": I_MINUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
        J: J_PLUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
        "-J": J_MINUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
        K: K_PLUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
        "-K": K_MINUS_FACE_CORNERS.map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner)),
    };
}

function getFlux(fluxes: GridCellFluxData["phaseFlux"], phase: Phase, direction: Direction, cellIndex: number) {
    if (cellIndex === -1) return 0;
    if (!fluxes[phase]) return 0;

    const fluxKey = DIRECTION_TO_FLUX_KEY_MAP[direction];
    return fluxes[phase][fluxKey][cellIndex];
}

function getCellCorners(cellCornersFloat32Arr: Float32Array, cellIndex: number): number[][] {
    return range(0, 8).map((corner) => getCellCorner(cellCornersFloat32Arr, cellIndex, corner));
}

// Grid Z is depth (increasing downward, TVD-style); negate for a Z-up world, same
// convention makeGridCellFluxBoundingBox uses and that Grid3DLayer applies internally
// via its own ZIncreasingDownwards flag -- LineLayer/SolidPolygonLayer/TextLayer have
// no equivalent, so it has to happen here instead.
function getCellCorner(cellCornersFloat32Arr: Float32Array, cellIndex: number, corner: number): number[] {
    const offset = cellIndex * 24 + corner * 3;
    return [cellCornersFloat32Arr[offset], cellCornersFloat32Arr[offset + 1], -cellCornersFloat32Arr[offset + 2]];
}

function computeFaceArea(corners: number[][]) {
    /*
        0     1
           
        2     3
    */

    // The face is an irregular polygon. It's area is the sum of the two triangles it makes
    const triangle1 = [corners[0], corners[1], corners[2]];
    const triangle2 = [corners[1], corners[2], corners[3]];

    return computeTriangleArea(triangle1) + computeTriangleArea(triangle2);
    // return 20;
}
function computeTriangleArea(corners: number[][]) {
    /*
           0

        2     1
    */

    const [v0, v1, v2] = corners.map(fromArray);

    const ab = subtract(v1, v0);
    const ac = subtract(v2, v0);

    const crossP = cross(ab, ac);

    return length(crossP) * 0.5;
}

function getCellNeighborIndices(
    cellIndex: number,
    nx: number,
    ny: number,
    k: number,
    activeCells: Uint8Array<ArrayBufferLike>,
): FaceData<number> {
    function ifActive(idx: number) {
        if (activeCells[idx]) return idx;
        return -1;
    }

    // prettier-ignore
    return {
          I:  cellIndex + 1 < nx * ny  ? ifActive(cellIndex + 1) : -1,
        "-I": cellIndex - 1 >= 0       ? ifActive(cellIndex - 1) : -1,
          J:  cellIndex + nx < nx * ny ? ifActive(cellIndex + nx) : -1,
        "-J": cellIndex - nx >= 0      ? ifActive(cellIndex - nx) : -1,
          K:  k + 1 < k                ? ifActive(cellIndex + nx * ny) : -1,
        "-K": k - 1 >= 0               ? ifActive(cellIndex - nx * ny) : -1,
    };
}
