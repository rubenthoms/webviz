export type Phase = "oil" | "gas" | "water";
export enum PhaseEnum {
    OIL = "oil",
    GAS = "gas",
    WATER = "water",
}

/**
 * Normalized grid directions. K moves downwards
 *
 * ```
 *     -j
 * -i ███ i
 *      j
 * ```
 */
export type Direction = "i" | "j" | "k";
