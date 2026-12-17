import { useSyncExternalStore } from 'react'

/** 全 App 共用的提示訊息（底部浮出約 3 秒） */
export type Toast = { id: number; text: string; link?: [label: string, href: string] }
let cur: Toast | null = null
const subs = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string, link?: Toast['link']) {
  cur = { id: Date.now(), text, link }
  subs.forEach((f) => f())
  clearTimeout(timer)
  timer = setTimeout(() => { cur = null; subs.forEach((f) => f()) }, 3500)
}
export const useToast = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => cur)
