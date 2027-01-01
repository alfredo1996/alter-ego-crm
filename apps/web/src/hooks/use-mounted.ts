"use client"

import { useEffect, useRef } from "react"

/** Whether the component is still on screen: what a save that reads before it writes asks, once it has read. */
export function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => void (mounted.current = false)
  }, [])
  return mounted
}
