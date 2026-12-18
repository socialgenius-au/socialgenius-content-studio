/** Original, editable vector frame constructions for Social Genius. No external artwork or raster assets. */
export interface CreativeFramePreset {id:string;name:string;category:string;contour:boolean;primary:string;accent:string;thickness:number;inset:number;gap:number;corner:number}
const build=(category:string,rows:[string,string,boolean,number,number,number,number][],primary:string,accent:string):CreativeFramePreset[]=>rows.map(([id,name,contour,thickness,inset,gap,corner])=>({id,name,category,contour,primary,accent,thickness,inset,gap,corner}))
export const CREATIVE_FRAMES:readonly CreativeFramePreset[]=[
 ...build('Essential',[
 ['hairline','Fine hairline',true,.003,.035,.015,.025],['bold','Bold outline',true,.023,.023,.015,.025],['double','Double line',true,.005,.03,.018,.025],['triple','Triple line',true,.004,.027,.012,.025],['rounded','Soft corners',true,.006,.035,.015,.12],['dashed','Tailored dash',true,.005,.036,.012,.04],['beaded','Pearl beading',true,.009,.036,.013,.04],
 ],'#665a46','#bba36c'),
 ...build('Editorial',[
 ['crop','Editorial crop marks',false,.007,.04,.018,.16],['corner-double','Double corner marks',false,.005,.04,.023,.18],['top-bottom','Top & bottom rules',false,.005,.045,.017,.12],['side-rules','Side rules',false,.007,.045,.017,.12],['offset','Offset outline',false,.005,.045,.028,.05],['open-edge','Open edge',false,.007,.04,.02,.18],
 ],'#294842','#af9364'),
 ...build('Art Deco',[
 ['deco-chamfer','Chamfered gold',false,.005,.036,.018,.12],['deco-stepped','Stepped corners',false,.006,.036,.017,.14],['deco-fan','Deco fans',false,.004,.036,.017,.16],['deco-diamond','Diamond medallions',false,.005,.04,.018,.11],['deco-sun','Sunburst corners',false,.004,.045,.02,.17],['deco-arch','Arched gallery',false,.006,.035,.02,.18],
 ],'#9c783c','#4f5142'),
 ...build('Heritage',[
 ['heritage-flourish','Corner flourishes',false,.004,.04,.018,.16],['heritage-scallop','Scalloped edge',false,.005,.045,.035,.1],['heritage-vine','Trailing vine',false,.004,.045,.024,.14],['heritage-scroll','Curved scroll',false,.004,.04,.02,.16],['heritage-rosette','Rosette corners',false,.004,.055,.018,.13],['heritage-trellis','Lattice edge',false,.004,.04,.025,.12],
 ],'#876745','#778568'),
 ...build('Creative',[
 ['ticket','Ticket perforation',false,.006,.035,.022,.075],['squiggle','Wavy border',false,.005,.04,.036,.075],['stitch','Stitched border',true,.005,.035,.014,.035],['checker','Alternating blocks',false,.014,.04,.025,.04],['ribbon','Ribbon corners',false,.008,.04,.023,.15],
 ],'#a44e51','#deaa79'),
]
const map=new Map(CREATIVE_FRAMES.map(p=>[p.id,p]))
export const creativeFramePreset=(id:string)=>map.get(id)
