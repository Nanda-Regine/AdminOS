import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'

/** True while this screen is on top and the app is in the foreground — the only time it should poll. */
export function useScreenActive(): boolean {
  const [focused, setFocused] = useState(false)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')

  useFocusEffect(useCallback(() => {
    setFocused(true)
    return () => setFocused(false)
  }, []))

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'))
    return () => sub.remove()
  }, [])

  return focused && foreground
}
