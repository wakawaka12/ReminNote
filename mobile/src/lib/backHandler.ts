import { useEffect, useRef } from 'react'

type BackEntry = {
  id: number
  priority: number
  handler: () => void
}

let nextId = 1
const entries: BackEntry[] = []

/**
 * 注册移动端返回手势/物理返回键处理器（按 priority 降序、后注册优先）。
 */
export function useBackHandler(active: boolean, onBack: () => void, priority = 50): void {
  const ref = useRef(onBack)
  ref.current = onBack

  useEffect(() => {
    if (!active) return
    const entry: BackEntry = {
      id: nextId++,
      priority,
      handler: () => ref.current()
    }
    entries.push(entry)
    return () => {
      const idx = entries.findIndex((e) => e.id === entry.id)
      if (idx >= 0) entries.splice(idx, 1)
    }
  }, [active, priority])
}

/**
 * 派发一次返回动作：返回 true 表示已被页面内弹层/子页/非首页 tab 消费。
 */
export function dispatchBackAction(): boolean {
  if (entries.length === 0) return false
  let bestIdx = 0
  for (let i = 1; i < entries.length; i++) {
    const cur = entries[i]
    const best = entries[bestIdx]
    if (cur.priority > best.priority || (cur.priority === best.priority && cur.id > best.id)) {
      bestIdx = i
    }
  }
  const target = entries[bestIdx]
  if (!target) return false
  target.handler()
  return true
}
