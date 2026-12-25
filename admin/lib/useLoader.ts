'use client'

import { useCallback, useEffect, useState } from 'react'

// Charge des données à l'ouverture de la page, puis chaque fois que l'on y revient
export function useLoader<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await load())
      setFailed(false)
    } catch (error) {
      console.error(error)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [load])

  useEffect(() => {
    reload()
    const onVisible = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  return { data, setData, failed, loading, reload }
}
