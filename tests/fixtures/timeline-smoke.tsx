import {createRoot} from 'react-dom/client'
import PhotoTimelineView from '../../src/modules/gallery/PhotoTimelineView'
import thumbnail from '../../icons/icon.png?no-inline'
import '../../src/styles/main.css'
const photos=[]
for(let i=0;i<7000;i++){
  const day=new Date(Date.UTC(2006,0,1+(i%6200))).toISOString().slice(0,10)
  photos.push({id:String(i),name:i+'.jpg',creation:day+'T12:00:00',createdAt:day,
    modification:null,isFolder:false,isDeleted:false,mediaType:'image',
    contentType:'image/jpeg',hasThumb:i+1,contentHash:thumbnail.split('/').pop(),imageWidth:1200,imageHeight:800,size:50000})
}
const context={library:{fileServer:location.origin,path:'synthetic'},current:{}}
createRoot(document.getElementById('root')).render(
  <div className="flex h-dvh flex-col">
    <PhotoTimelineView mapRows={location.search==='?map'} entries={photos} rows={{}} context={context} paddingX={0} contentClassName="pb-3 pt-2"/>
  </div>
)
