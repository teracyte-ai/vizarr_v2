/**
 * @module
 * Image geometry, card placement and the FOV, shared by the app's tools. Each
 * tool's folder may import from here, and this folder imports only from packages, never
 * from a tool or the rest of the app.
 */
export { clampToImage, imagePointLocator, imageSize, isOnImage } from "./geometry";
export type { ImageGeometry, Point } from "./geometry";

export { CARD_GAP, TOOLBAR_WIDTH } from "./layout";

export { fieldOf } from "./source";
