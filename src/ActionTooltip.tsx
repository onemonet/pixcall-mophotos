import {Tooltip} from '@heroui/react'
import {useState,type ReactElement} from 'react'

/**
 * HeroUI tooltip with a hover/focus target independent of the child Button.
 * Disabled HeroUI buttons cannot emit pointer events, but the wrapper can.
 * Controlled isOpen avoids losing pointer handlers through custom button props.
 */
export default function ActionTooltip({label,children,placement='top'}:{
  label:string;children:ReactElement;placement?:'top'|'bottom'|'left'|'right'
}){
  const [open,setOpen]=useState(false)
  return <Tooltip content={label} placement={placement} isOpen={open}
    showArrow disableAnimation closeDelay={0}>
    <span className="inline-flex shrink-0 items-center justify-center"
      onPointerEnter={event=>{if(event.pointerType!=='touch')setOpen(true)}}
      onPointerLeave={()=>setOpen(false)}
      onFocusCapture={()=>setOpen(true)}
      onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget))setOpen(false)}}>
      {children}
    </span>
  </Tooltip>
}
