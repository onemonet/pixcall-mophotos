import type {ReactNode} from 'react'

export default function SettingsSection({title,children,first=false,spacious=false}:{title:string;children:ReactNode;first?:boolean;spacious?:boolean}){
  const spacing=spacious?'space-y-3':'space-y-2'
  const separator=first?'':' border-t border-divider pt-3'
  return <section className={spacing+separator}>
    <h2 className="text-base font-semibold text-default-700">{title}</h2>
    {children}
  </section>
}
