// Display only: 160 mm square, current crosshair retained as the coordinate origin.
// These bounds do not certify robot reachability or change controller calibration.
export const DISPLAY_WORKSPACE=Object.freeze({x_min:-80,x_max:80,y_min:-80,y_max:80});
export const DISPLAY_SCALE=148/120; // Preserve the existing mm-to-pixel scale; enlarge the frame.
export function workspacePoint(x,y,width){return [width/2+x*DISPLAY_SCALE,134-y*DISPLAY_SCALE];}

// Axis-aligned 30mm footprint illustration; raw detection centers are unchanged.
export const BLOCK_EDGE_MM=30;
export const BLOCK_EDGE_PX=BLOCK_EDGE_MM*DISPLAY_SCALE;
export function footprintBounds(point){
 const half=BLOCK_EDGE_MM/2;
 return {x_min:point.x_mm-half,x_max:point.x_mm+half,y_min:point.y_mm-half,y_max:point.y_mm+half};
}
