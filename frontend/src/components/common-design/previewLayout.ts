/** Read-only preview geometry, in pixels (or any consistent unit).
 * The explicit placement simulation is the only path that uses cover. */
export function previewScale(width:number,height:number,availableWidth:number,availableHeight:number,crop=false):number {
 if(![width,height,availableWidth,availableHeight].every(n=>Number.isFinite(n)&&n>0))return 0
 return (crop?Math.max:Math.min)(availableWidth/width,availableHeight/height)
}

export function previewBox(width:number,height:number,availableWidth:number,availableHeight:number,crop=false) {
 const scale=previewScale(width,height,availableWidth,availableHeight,crop)
 return {width:width*scale,height:height*scale}
}

/** Whole artwork normally owns its native aperture. Grid and TikTok photo previews
 * keep their existing placement aperture, letterboxing the original by default. */
export function previewPresentation(sourceRatio:number,targetRatio:number,whole:boolean,clean:boolean,keepAperture:boolean) {
 const crop=!clean&&!whole&&Math.abs(sourceRatio-targetRatio)>.001
 return {ratio:clean||(whole&&!keepAperture)?sourceRatio:targetRatio,crop}
}

/** Reserve the real surrounding UI before fitting the aperture. On exceptionally
 * short screens where chrome consumes the entire viewport, keep a useful artwork
 * viewport and let only the platform card scroll rather than clipping the design. */
export function previewAvailableHeight(viewportHeight:number,chromeHeight:number) {
 const remaining=viewportHeight-Math.max(0,chromeHeight)
 return remaining>0?remaining:Math.max(1,viewportHeight/2)
}

/** Keep artwork primary even on a short screen with caption/profile chrome.
 * The simulated card can scroll, rather than reducing the creative to a sliver. */
export function previewArtworkHeight(viewportHeight:number,chromeHeight:number,grid=false) {
 const fitted=previewAvailableHeight(viewportHeight,chromeHeight)
 return grid?fitted:Math.max(fitted,Math.max(1,viewportHeight*.72))
}
