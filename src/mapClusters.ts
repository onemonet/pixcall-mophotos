// Web Mercator clusters are fixed in world pixels at each zoom. Pan does not
// rebuild or reposition markers, avoiding photo thumbnails trailing the map.
export type GeoPoint={id:string;lat:number;lng:number}
export type GeoGroup<T extends GeoPoint>={lat:number;lng:number;items:T[]}
export function clusterMapPoints<T extends GeoPoint>(points:T[],zoom:number,radius=76):GeoGroup<T>[]{
  const scale=256*Math.pow(2,Math.round(zoom))
  const buckets=new Map<string,Array<{x:number;y:number;latSum:number;lngSum:number;items:T[]}>>()
  const groups:Array<{x:number;y:number;latSum:number;lngSum:number;items:T[]}>=[]
  for(const point of points){
    const lat=Math.max(-85.05112878,Math.min(85.05112878,point.lat))*Math.PI/180
    const x=(point.lng+180)/360*scale
    const y=(1-Math.log(Math.tan(Math.PI/4+lat/2))/Math.PI)/2*scale
    const gx=Math.floor(x/radius),gy=Math.floor(y/radius)
    let nearest:typeof groups[number]|undefined,nearestDistance=radius*radius
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      for(const group of buckets.get(String(gx+dx)+','+String(gy+dy))??[]){
        const distance=(x-group.x)**2+(y-group.y)**2
        if(distance<nearestDistance){nearest=group;nearestDistance=distance}
      }
    }
    if(nearest){
      const n=nearest.items.length
      nearest.items.push(point)
      nearest.x=(nearest.x*n+x)/(n+1)
      nearest.y=(nearest.y*n+y)/(n+1)
      nearest.latSum+=point.lat
      nearest.lngSum+=point.lng
    }else{
      const group={x,y,latSum:point.lat,lngSum:point.lng,items:[point]}
      groups.push(group)
      const key=String(gx)+','+String(gy)
      buckets.set(key,[...(buckets.get(key)??[]),group])
    }
  }
  return groups.map(g=>({lat:g.latSum/g.items.length,lng:g.lngSum/g.items.length,items:g.items}))
}
