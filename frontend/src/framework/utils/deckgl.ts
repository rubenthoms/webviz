import type {
    Accessor,
    AccessorContext,
    AccessorFunction,
    ChangeFlags,
    Color,
    Layer,
    PickingInfo,
} from "@deck.gl/core";
/**
 * Subsurface uses the modelMatrix prop to enable vertical scaling on layers, which causes the coordinates to no longer match the real world
 * coordinates (aka "normal" space). Built-in subsurface-comp layers will revert this when picking, but our custom layers do not. Use this
 * utility in getPickingInfo functions to ensure un-scaled coordinates are being used
 * layers
 * @param pick A PickingInfo object from a deck.gl layer
 * @param layerInstance The layer instance that the PickingInfo was generated from
 * @returns A copy of the picking info with the pick-coordinate reverted to normal-space
 */
export function transformPickToNormalSpace<TPickingInfo extends PickingInfo<any, object>>(
    pick: TPickingInfo,
    layerInstance: Layer,
): TPickingInfo {
    if (pick.coordinate && pick.coordinate.length === 3) {
        const modelMatrix = layerInstance.props.modelMatrix;
        const zScale = modelMatrix?.[10] ?? 1;
        const revertedZCoord = pick.coordinate[2] / zScale;

        return {
            ...pick,
            coordinate: pick.coordinate.toSpliced(-1, 1, revertedZCoord),
        };
    }

    return pick;
}

const defaultContext = { index: -1, data: [], target: [] };

export function applyAccessor<In, Out>(
    accessor: Accessor<In, Out>,
    datum: In,
    ctx: AccessorContext<In> = defaultContext,
): Out {
    if (typeof accessor === "function") {
        return (accessor as AccessorFunction<In, Out>)(datum, ctx);
    }

    return accessor;
}

export function normalizeColor(color: Color): [number, number, number, number] {
    return [color[0] / 255, color[1] / 255, color[2] / 255, (color[3] ?? 255) / 255];
}

export function updateTriggerChanged(changeFlags: ChangeFlags, triggerId: string) {
    if (!changeFlags.updateTriggersChanged) return false;

    return changeFlags.updateTriggersChanged[triggerId] ?? false;
}
