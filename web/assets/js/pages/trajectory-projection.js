import {workspacePoint} from './workspace-display.js?v=160-1';
// Fixed display transform per carry cycle. No position-dependent base attraction.
export const binSlots = width=>({yellow:[width/2-188,150],green:[width/2-188,235],red:[width/2+188,150],blue:[width/2+188,235]});
export const landingSlots=width=>Object.fromEntries(Object.entries(binSlots(width)).map(([c,p])=>[c,[p[0]+35,p[1]+17]]));
const plain=(p,ws,w)=>workspacePoint(p[0],p[1],w);
export function makeProjection(cycle,workspace,width,referenceEnd,referencePoints=[]) {
  const origin=cycle.points[0]?.p;
  const end=cycle.released?cycle.points.at(-1)?.p:referenceEnd;
  const slot=binSlots(width)[cycle.color];
  if(!origin||!end||!slot)return null;
  const u=[end[0]-origin[0],-(end[1]-origin[1])],start=plain(origin,workspace,width);
  const d=u[0]*u[0]+u[1]*u[1];
  if(d<400)return null;
  // Choose a point inside the existing bin, using only uniform scaling/rotation.
  // This fits the schematic without compressing one direction or attracting to the base.
  let best;
  const points=cycle.released?cycle.points.map(p=>p.p):referencePoints;
  for(const dx of [0,-32,32])for(const dy of [0,-16,16]) {
    const destination=[slot[0]+dx,slot[1]+dy],v=[destination[0]-start[0],destination[1]-start[1]];
    const a=(u[0]*v[0]+u[1]*v[1])/d,b=(u[0]*v[1]-u[1]*v[0])/d;
    const tr={origin:[...origin],start,a,b,reference:!cycle.released};
    const overflow=points.reduce((sum,p)=>{
      const [x,y]=schematicPoint(p,cycle,workspace,width,tr);
      return sum+Math.max(80-x,x-(width-80),25-y,y-370,0)**2;
    },0);
    const score=overflow*10000+dx*dx+dy*dy;
    if(!best||score<best.score)best={...tr,score};
  }
  return best;
}
export function schematicPoint(p,cycle,workspace,width,projection) {
  const tr=projection||(cycle?.released?makeProjection(cycle,workspace,width):null);
  if(!tr)return plain(p,workspace,width);
  const dx=p[0]-tr.origin[0],dy=-(p[1]-tr.origin[1]);
  return [tr.start[0]+tr.a*dx-tr.b*dy,tr.start[1]+tr.b*dx+tr.a*dy];
}
// Remove subpixel jitter only, without adding curves or changing robot coordinates.
export function simplifyLine(points,tolerance=.65) {
  if(points.length<3)return points;
  const a=points[0],b=points.at(-1),dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  let max=-1,index=0;
  points.slice(1,-1).forEach((p,i)=>{
    const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
    const distance=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
    if(distance>max){max=distance;index=i+1;}
  });
  return max<=tolerance?[a,b]:[...simplifyLine(points.slice(0,index+1),tolerance).slice(0,-1),...simplifyLine(points.slice(index),tolerance)];
}
