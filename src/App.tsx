import { useEffect, useState } from 'react'
import './index.css'
import {
  TIME_ZONE_OPTIONS,
  addMinutesToClockTime,
  formatAge,
  formatClockTimestamp,
  formatElapsedSince,
  formatEventTimestamp,
  formatSummaryDateLabel,
  isClockRangeActive,
  resolveTimeZone,
  timeZoneClockToUtc,
  utcClockToTimeZoneTime
} from './time'

function formatWeight(gramsStr: string) {
  if (!gramsStr) return 'Unknown'
  const grams = parseInt(gramsStr, 10)
  return `${(grams / 1000).toFixed(1)}kg`
}


function getBatteryPercentage(device: any) {
  const candidates = [
    device?.battery_percentage,
    device?.status?.battery_percentage,
    device?.battery,
    device?.status?.battery,
    device?.status?.battery_level,
    device?.control?.battery,
    device?.control?.battery_level
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  }

  return null
}

function getBatteryVoltage(device: any) {
  const candidates = [
    device?.battery,
    device?.status?.battery,
    device?.control?.battery
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  }

  return null
}

type HistoryEvent = {
  id: number
  type: number
  createdAt: string
  tone: 'safe' | 'alert' | 'info'
  title: string
  detail: string
  meta: string
}

type DailySummaryDay = {
  date: string
  insideMs: number
  outsideMs: number
  inside: string
  outside: string
  periods: Array<{
    state: string
    start: string
    end: string
    durationMs: number
    duration: string
  }>
}

type DailySummary = {
  today: DailySummaryDay | null
  days: DailySummaryDay[]
  timeZone?: string
}

type SolarPreview = {
  address: string
  date: string
  timeZone: string
  sunrise: string
  sunset: string
  adjustedUnlock: string
  adjustedLock: string
}

type SmartSettings = {
  enabled: boolean
  address: string
  lockOffset: number
  unlockOffset: number
  timeZoneOverride: string
  solarPreview?: SolarPreview | null
}

function App() {
  const [pet, setPet] = useState<any>(null)
  const [hub, setHub] = useState<any>(null)
  const [device, setDevice] = useState<any>(null)
  const [household, setHousehold] = useState<any>(null)
  const [history, setHistory] = useState<HistoryEvent[]>([])
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null)
  const [expandedSummaryDay, setExpandedSummaryDay] = useState<string | null>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Theme
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const stored = typeof window !== 'undefined' ? localStorage.getItem('cattrackr-theme') : null
    if (stored === 'light' || stored === 'dark') return stored
    return 'light'
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('cattrackr-theme', theme)
  }, [theme])

  const toggleTheme = () => setTheme(prev => prev === 'dark' ? 'light' : 'dark')

  const themeIcon = theme === 'dark' ? '◐' : '◑'
  
  // Custom manual curfew & mode
  const [curfewEnabled, setCurfewEnabled] = useState(false)
  const [lockTime, setLockTime] = useState('')
  const [unlockTime, setUnlockTime] = useState('')
  const [lockingMode, setLockingMode] = useState<number>(0)
  const [apiFlapState, setApiFlapState] = useState<{
    locking: number
    curfewEnabled: boolean
    lockTime: string
    unlockTime: string
  } | null>(null)
  const [timeSince, setTimeSince] = useState('Unknown')
  const [updatingPosition, setUpdatingPosition] = useState<number | null>(null)
  const [updatingLock, setUpdatingLock] = useState<number | null>(null)
  const [flash, setFlash] = useState<{msg: string, ok: boolean} | null>(null)

  const showFlash = (msg: string, ok: boolean) => {
    setFlash({ msg, ok })
    setTimeout(() => setFlash(null), 3000)
  }

  const handleLogout = async () => {
    try {
      await fetch('/auth/logout', {
        method: 'POST',
        headers: {
          Accept: 'application/json'
        }
      })
    } finally {
      window.location.assign('/login')
    }
  }

  // Smart Solar Curfew Settings
  const [smartSettings, setSmartSettings] = useState<SmartSettings>({
    enabled: false, address: '', lockOffset: 0, unlockOffset: 0, timeZoneOverride: ''
  })
  const [draftAddress, setDraftAddress] = useState('')
  const [solarPreview, setSolarPreview] = useState<SolarPreview | null>(null)
  const [solarLoading, setSolarLoading] = useState(false)
  const [settingSolarAddress, setSettingSolarAddress] = useState(false)
  const [showCurfewEditor, setShowCurfewEditor] = useState(false)

  const LOCK_MODES = [
    { value: 0, label: "Standard (Respect Curfew)", icon: "🔓" },
    { value: 1, label: "Manual Lock (Permanent Lock)", icon: "🔒" }
  ]

  const fetchHistoryPage = async (page: number) => {
    setHistoryLoading(true)
    try {
      const resp = await fetch(`/api/history?page=${page}&pageSize=10`)
      if (!resp.ok) throw new Error(`API returned ${resp.status}`)
      const data = await resp.json()
      setHistory(data.events || [])
      // The server only sends the daily summary with page 1; keep it while browsing older pages.
      if (page === 1) setDailySummary(data.dailySummary || null)
      setHistoryPage(data.page || page)
      setHistoryHasMore(Boolean(data.hasMore))
    } catch (error) {
      console.error('Failed to fetch history', error)
      if (page === 1) {
        setHistory([])
        setHistoryHasMore(false)
      }
    } finally {
      setHistoryLoading(false)
    }
  }

  const fetchSolarPreview = async (settings: SmartSettings = smartSettings) => {
    if (!settings.address?.trim()) {
      setSolarPreview(null)
      return
    }

    setSolarLoading(true)
    try {
      const query = new URLSearchParams({
        address: settings.address,
        lockOffset: String(settings.lockOffset ?? 0),
        unlockOffset: String(settings.unlockOffset ?? 0)
      })
      if (settings.timeZoneOverride?.trim()) {
        query.set('timeZoneOverride', settings.timeZoneOverride.trim())
      }
      const resp = await fetch(`/api/solar-preview?${query.toString()}`)
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}))
        throw new Error(body.detail || `API returned ${resp.status}`)
      }
      setSolarPreview(await resp.json())
    } catch (error: any) {
      console.error('Failed to fetch solar preview', error)
      const detail = String(error.message || '')
      if (detail.includes('geocode')) {
        showFlash('Could not find that solar address. Check spelling and try a more specific address.', false)
      } else {
        showFlash('Could not look up solar times. Check the address and try again.', false)
      }
    } finally {
      setSolarLoading(false)
    }
  }

  const fetchData = async () => {
    try {
      const bootstrapRes = await fetch('/api/bootstrap')

      if (bootstrapRes.ok) {
        const data = await bootstrapRes.json()
        const pets = data.pets || []
        const devices = data.devices || []
        const households = data.households || []
        const nextHousehold = households[0] || null
        const nextSmartSettings: SmartSettings = data.smartSettings ?? {
          enabled: false, address: '', lockOffset: 0, unlockOffset: 0, timeZoneOverride: '', solarPreview: null
        }
        const nextTimeZone = resolveTimeZone(nextSmartSettings.timeZoneOverride, nextHousehold?.timezone?.timezone, data.dailySummary?.timeZone)

        if (pets.length > 0) setPet(pets[0])
        const h = devices.find((d: any) => d.product_id === 1)
        const flap = devices.find((d: any) => [3, 6, 9, 10].includes(d.product_id))

        if (h) setHub(h)
        if (flap) {
          setDevice(flap)
          const state = data.state

          if (state?.curfew) {
            const curfew = Array.isArray(state.curfew) ? state.curfew[0] : state.curfew
            const nextState = {
              locking: state.locking ?? 0,
              curfewEnabled: curfew.enabled || false,
              lockTime: utcClockToTimeZoneTime(curfew.lock_time || '18:00:00', nextTimeZone),
              unlockTime: utcClockToTimeZoneTime(curfew.unlock_time || '06:00:00', nextTimeZone)
            }
            setApiFlapState(nextState)
            setLockingMode(nextState.locking)
            setCurfewEnabled(nextState.curfewEnabled)
            setLockTime(nextState.lockTime)
            setUnlockTime(nextState.unlockTime)
          } else {
            // Fallback: embedded flap control times from Sure behave like UTC clock values.
            const curfew = flap.control?.curfew
              ? (Array.isArray(flap.control.curfew) ? flap.control.curfew[0] : flap.control.curfew)
              : null
            const nextState = {
              locking: flap.control?.locking ?? 0,
              curfewEnabled: curfew?.enabled || false,
              lockTime: utcClockToTimeZoneTime(curfew?.lock_time ? `${curfew.lock_time.slice(0, 5)}:00` : '18:00:00', nextTimeZone),
              unlockTime: utcClockToTimeZoneTime(curfew?.unlock_time ? `${curfew.unlock_time.slice(0, 5)}:00` : '06:00:00', nextTimeZone)
            }
            setApiFlapState(nextState)
            setLockingMode(nextState.locking)
            setCurfewEnabled(nextState.curfewEnabled)
            setLockTime(nextState.lockTime)
            setUnlockTime(nextState.unlockTime)
          }
        }
        if (households.length > 0) setHousehold(nextHousehold)
        setSmartSettings(nextSmartSettings)
        setDraftAddress(nextSmartSettings.address || '')
        if (data.solarPreview) {
          setSolarPreview(data.solarPreview)
        } else if (data.smartSettings?.address) {
          void fetchSolarPreview(nextSmartSettings)
        } else {
          setSolarPreview(null)
        }

        setHistory(data.history || [])
        setDailySummary(data.dailySummary || null)
        setHistoryPage(1)
        setHistoryHasMore((data.history || []).length === 10)
        void fetchHistoryPage(1)
      }
    } catch (e: any) {
      console.error(e)
      setLoadError('Could not connect to Sure Petcare servers. Check your credentials and network connection.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  useEffect(() => {
    if (pet?.position?.since) {
      const interval = setInterval(() => {
        setTimeSince(formatElapsedSince(pet?.position?.since))
      }, 60000)
      setTimeSince(formatElapsedSince(pet?.position?.since))
      return () => clearInterval(interval)
    }
  }, [pet])

  useEffect(() => {
    if (smartSettings.address?.trim()) {
      void fetchSolarPreview(smartSettings)
    }
  }, [smartSettings.timeZoneOverride])

  const handleUpdateLocking = async (modeValue: number) => {
    if (!device) return
    setUpdatingLock(modeValue)
    try {
      const resp = await fetch(`/api/devices/${device.id}/state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locking: modeValue })
      })
      if (!resp.ok) throw new Error(`API returned ${resp.status}`)
      await fetchData()
      showFlash(modeValue === 0 ? 'Standard mode enabled. Curfew will control the flap.' : 'Manual lock enabled. Curfew will not unlock the flap.', true)
    } catch (e: any) {
      console.error(e)
      showFlash(`Failed to change lock mode: ${e.message}`, false)
    } finally {
      setUpdatingLock(null)
    }
  }

  const handleUpdatePosition = async (pos: number) => {
    if (!pet) return
    setUpdatingPosition(pos)
    try {
      const resp = await fetch(`/api/pets/${pet.id}/state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position: pos })
      })
      if (resp.status !== 204 && !resp.ok) throw new Error(`API returned ${resp.status}`)
      setPet((current: any) => current ? {
        ...current,
        position: {
          ...current.position,
          where: pos,
          since: new Date().toISOString()
        }
      } : current)
      await fetchData()
      showFlash(pos === 1 ? 'Marked as Inside!' : 'Marked as Outside!', true)
    } catch (e: any) {
      console.error("Failed to update position", e)
      showFlash(`Failed to update position: ${e.message}`, false)
    } finally {
      setUpdatingPosition(null)
    }
  }

  const evaluateLockStatus = () => {
    if (!apiFlapState) return { label: 'Unknown', tone: 'away', detail: 'Awaiting API state' }
    if (apiFlapState.locking === 1) return { label: 'Flap Locked', tone: 'away', detail: 'API: Manual Lock active. Curfew will not unlock the flap.' }
    if (apiFlapState.locking === 2) return { label: 'Flap Locked', tone: 'away', detail: 'API: Manual Keep Out active.' }
    if (apiFlapState.locking === 3) return { label: 'Flap Locked', tone: 'away', detail: 'API: Manual full lock active.' }
    if (apiFlapState.curfewEnabled && isClockRangeActive(apiFlapState.lockTime, apiFlapState.unlockTime, effectiveTimeZone)) {
      return { label: 'Flap Locked', tone: 'away', detail: `API: Standard mode. Curfew active until ${apiFlapState.unlockTime}` }
    }

    return { label: 'Flap Unlocked', tone: '', detail: apiFlapState.curfewEnabled ? 'API: Standard mode. Waiting for next curfew.' : 'API: Standard mode. No active lock.' }
  }

  const handleSaveManualCurfew = async () => {
    if (!device) return
    setSaving(true)
    try {
      // Manual curfew is the explicit override path, so disable solar scheduling first.
      const settingsResp = await fetch('/api/smart-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...smartSettings,
          enabled: false
        })
      })
      if (!settingsResp.ok) throw new Error(`API returned ${settingsResp.status}`)

      const resp = await fetch(`/api/devices/${device.id}/state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curfew: [{
            enabled: curfewEnabled,
            lock_time: timeZoneClockToUtc(lockTime, effectiveTimeZone),
            unlock_time: timeZoneClockToUtc(unlockTime, effectiveTimeZone)
          }]
        })
      })
      if (!resp.ok) throw new Error(`API returned ${resp.status}`)
      await fetchData()
      showFlash('Manual curfew saved. Solar scheduling was turned off.', true)
    } catch (e: any) {
      console.error("Failed to update curfew", e)
      showFlash(`Failed to save curfew: ${e.message}`, false)
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSmartCurfew = async () => {
    setSaving(true)
    try {
      const nextSettings = {
        ...smartSettings,
        solarPreview: proposedSolarPreview ?? smartSettings.solarPreview ?? null
      }
      const resp = await fetch('/api/smart-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSettings)
      })
      if (!resp.ok) throw new Error(`API returned ${resp.status}`)
      setSmartSettings(nextSettings)
      if (proposedSolarPreview) {
        setSolarPreview(proposedSolarPreview)
      }
      showFlash('Smart settings saved. Solar sync is running in the background.', true)
      await fetchData()
    } catch (e: any) {
      console.error("Failed to update smart curfew", e)
      showFlash(`Failed to save smart settings: ${e.message || 'Unknown error'}`, false)
    } finally {
      setSaving(false)
    }
  }

  const handleSetSolarAddress = async () => {
    const nextAddress = draftAddress.trim()
    if (!nextAddress) return

    const nextSettings = {
      ...smartSettings,
      address: nextAddress
    }

    setSettingSolarAddress(true)
    try {
      const query = new URLSearchParams({
        address: nextAddress,
        lockOffset: String(nextSettings.lockOffset ?? 0),
        unlockOffset: String(nextSettings.unlockOffset ?? 0)
      })
      if (nextSettings.timeZoneOverride?.trim()) {
        query.set('timeZoneOverride', nextSettings.timeZoneOverride.trim())
      }
      const previewResp = await fetch(`/api/solar-preview?${query.toString()}`)
      if (!previewResp.ok) throw new Error(`Solar preview failed with ${previewResp.status}`)
      const preview = await previewResp.json()

      const saveResp = await fetch('/api/smart-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...nextSettings,
          solarPreview: preview
        })
      })
      if (!saveResp.ok) throw new Error(`API returned ${saveResp.status}`)
      setSmartSettings({
        ...nextSettings,
        solarPreview: preview
      })
      setSolarPreview(preview)
      showFlash('Address saved. Solar times refreshed.', true)
    } catch (e: any) {
      console.error('Failed to save solar address', e)
      const detail = String(e.message || '')
      if (detail.includes('geocode')) {
        showFlash('Could not find that address. Please check spelling and try a more specific address.', false)
      } else {
        showFlash(`Failed to save address: ${detail || 'Unknown error'}`, false)
      }
    } finally {
      setSettingSolarAddress(false)
    }
  }

  const adjustSolarOffset = (key: 'lockOffset' | 'unlockOffset', delta: number) => {
    setSmartSettings((current) => ({
      ...current,
      [key]: (Number(current[key]) || 0) + delta
    }))
  }

  const householdTimeZone = resolveTimeZone(household?.timezone?.timezone, dailySummary?.timeZone)
  const effectiveTimeZone = resolveTimeZone(smartSettings.timeZoneOverride, householdTimeZone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  const isOutside = pet?.position?.where === 2
  const lockStatus = evaluateLockStatus()
  const flapBatteryLevel = getBatteryPercentage(device)
  const flapBatteryVoltage = getBatteryVoltage(device)
  const currentAppliedLock = apiFlapState?.lockTime ?? null
  const currentAppliedUnlock = apiFlapState?.unlockTime ?? null
    const proposedSolarPreview = solarPreview ? {
      ...solarPreview,
      adjustedUnlock: addMinutesToClockTime(solarPreview.sunrise, Number(smartSettings.unlockOffset) || 0),
      adjustedLock: addMinutesToClockTime(solarPreview.sunset, Number(smartSettings.lockOffset) || 0)
    } : null
  const curfewMode = smartSettings.enabled ? 'solar' : 'manual'
  const curfewSummaryLabel = curfewMode === 'solar' ? 'Solar mode active' : (curfewEnabled ? 'Manual curfew active' : 'Manual curfew off')
  const timeZoneLabel = smartSettings.timeZoneOverride || householdTimeZone

  return (
    <div className="dashboard">
      <div className="header-flex">
        <div className="header-copy">
          <div className="title-row">
            <h1>Cat TrackR</h1>
            <button
              className="btn btn-ghost btn-inline-utility theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {themeIcon}
            </button>
            <button className="btn btn-ghost btn-inline-utility" onClick={() => void handleLogout()}>
              Log Out
            </button>
          </div>
          <p className="subtitle">SureHub Integration</p>
        </div>
      </div>

      {flash && (
        <div style={{
          position: 'fixed', top: '20px', right: '20px', zIndex: 9999,
          padding: '12px 20px', borderRadius: '12px',
          background: flash.ok ? 'var(--accent)' : 'var(--error)',
          color: 'white', fontWeight: 600, fontSize: '0.9rem',
          boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
          animation: 'fadeIn 0.3s ease'
        }}>
          {flash.msg}
        </div>
      )}

      {loading ? (
        <p>Loading API Data...</p>
      ) : loadError ? (
        <div className="card" style={{ gridColumn: '1 / -1', padding: '32px', textAlign: 'center' }}>
          <p style={{ color: 'var(--error)', fontSize: '1.1rem', fontWeight: 600, marginBottom: '12px' }}>Connection Error</p>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>{loadError}</p>
          <button className="btn" onClick={() => { setLoadError(null); setLoading(true); fetchData() }}>
            Retry
          </button>
        </div>
      ) : (
        <div className="grid">
          
          <div className="card hero-card" style={{ gridColumn: '1 / -1', display: 'flex', gap: '24px', alignItems: 'center', flexWrap: 'wrap' }}>
            {pet?.photo?.location && (
              <img src={pet.photo.location} alt={pet.name} className="avatar" />
            )}
            <div className="hero-content" style={{ flex: 1, minWidth: '200px' }}>
              <div className="hero-status-row" style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <span className="value" style={{ margin: 0 }}>{pet?.name || 'Your Cat'}</span>
                <span className={`status-badge ${isOutside ? 'away' : ''}`}>
                  {isOutside ? 'Outside' : 'Inside'}
                </span>
                {device && (
                  <span className={`status-badge ${lockStatus.tone}`} style={{ marginLeft: 'auto' }}>
                    {lockStatus.label}
                  </span>
                )}
              </div>
              {device && (
                <p style={{ color: lockStatus.tone === 'away' ? 'var(--error)' : 'var(--success)', fontSize: '0.85rem', marginBottom: '8px' }}>
                  {lockStatus.detail}
                </p>
              )}
              <p style={{ color: "var(--text-secondary)", marginBottom: '4px' }}>
                {isOutside ? 'Outside' : 'Inside'} since <strong style={{ color: 'var(--text-primary)' }}>{formatClockTimestamp(pet?.position?.since, effectiveTimeZone)}</strong>, duration: <strong style={{ color: 'var(--text-primary)' }}>{timeSince}</strong>
              </p>
              {curfewEnabled && lockTime ? (
                <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginBottom: '16px' }}>
                  Curfew enforced: <strong style={{color:"var(--accent-hover)"}}>{lockTime} to {unlockTime}</strong> ({timeZoneLabel})
                </p>
              ) : (
                <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginBottom: '16px' }}>
                  No curfew enforced currently.
                </p>
              )}
              {solarPreview && (
                <div className="solar-hero-row">
                  <span className="solar-pill">☀️ Sunrise {solarPreview.sunrise}</span>
                  <span className="solar-pill">🌙 Sunset {solarPreview.sunset}</span>
                </div>
              )}

              {dailySummary?.today && (
                <div className="hero-summary-row">
                  <div className="history-summary-stat hero-summary-stat">
                    <div className="history-summary-stat-label">Today Inside</div>
                    <div className="history-summary-stat-value">{dailySummary.today.inside}</div>
                  </div>
                  <div className="history-summary-stat hero-summary-stat">
                    <div className="history-summary-stat-label">Today Outside</div>
                    <div className="history-summary-stat-value">{dailySummary.today.outside}</div>
                  </div>
                </div>
              )}
              
              <div className="metadata-grid">
                <div className="metadata-item">
                  <span className="metadata-label">Age</span>
                  <span className="metadata-value">{formatAge(pet?.date_of_birth)}</span>
                </div>
                <div className="metadata-item">
                  <span className="metadata-label">Weight</span>
                  <span className="metadata-value">{formatWeight(pet?.weight)}</span>
                </div>
                <div className="metadata-item">
                  <span className="metadata-label">Gender</span>
                  <span className="metadata-value">{pet?.gender === 0 ? 'Female ♀' : 'Male ♂'}</span>
                </div>
                <div className="metadata-item">
                  <span className="metadata-label">Spayed</span>
                  <span className="metadata-value">{pet?.spayed === 1 ? 'Yes' : 'No'}</span>
                </div>
              </div>
              
              <div className="action-row" style={{ marginTop: '16px' }}>
                <button
                  className={`btn ${!isOutside ? '' : 'btn-subtle'}`}
                  onClick={() => handleUpdatePosition(1)}
                  disabled={updatingPosition !== null || !isOutside}
                  style={{ padding: '6px 12px', fontSize: '0.8rem', background: !isOutside ? 'var(--accent)' : 'var(--bg-panel)', border: '1px solid var(--border)', color: !isOutside ? 'white' : 'var(--text-primary)' }}
                >
                  {updatingPosition === 1 ? 'Saving...' : 'Mark Inside'}
                </button>
                <button
                  className={`btn ${isOutside ? '' : 'btn-subtle'}`}
                  onClick={() => handleUpdatePosition(2)}
                  disabled={updatingPosition !== null || isOutside}
                  style={{ padding: '6px 12px', fontSize: '0.8rem', background: isOutside ? 'var(--error)' : 'var(--bg-panel)', border: '1px solid var(--border)', color: isOutside ? 'white' : 'var(--text-primary)' }}
                >
                  {updatingPosition === 2 ? 'Saving...' : 'Mark Outside'}
                </button>
              </div>
            </div>
          </div>



          <div className="card">
            <div className="card-header">
              <span>Flap Mode</span>
              <span>🚪</span>
            </div>
            
              <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <strong>Hardware Locking State:</strong>
              </div>

            <div className="mode-grid" style={{ marginBottom: '20px' }}>
              {LOCK_MODES.map(mode => (
                <button
                  key={mode.value}
                  className={`btn ${lockingMode === mode.value ? '' : 'btn-subtle'}`}
                  onClick={() => handleUpdateLocking(mode.value)}
                  disabled={updatingLock !== null}
                  style={{
                    padding: '12px',
                    background: lockingMode === mode.value ? 'var(--accent)' : 'var(--bg-panel)',
                    border: `1px solid ${lockingMode === mode.value ? 'var(--accent)' : 'var(--border)'}`,
                    color: lockingMode === mode.value ? 'white' : 'var(--text-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                    transition: '0.2s ease-in-out'
                  }}
                >
                  <span style={{ fontSize: '1.5rem' }}>{mode.icon}</span>
                  <span style={{ fontSize: '0.85rem' }}>{updatingLock === mode.value ? 'Saving...' : mode.label}</span>
                </button>
              ))}
            </div>

            <p style={{ color: "var(--text-secondary)", fontSize: "0.8rem", lineHeight: 1.5 }}>
              `Standard (Respect Curfew)` lets the schedule control the flap. `Manual Lock (Permanent Lock)` keeps the flap locked until you turn it off, and curfew will not unlock it.
            </p>
          </div>

          <div className="card">
            <div className="card-header">
              <span>Household Status</span>
              <span>📡</span>
            </div>
            
            <div style={{ marginBottom: '16px' }}>
              <strong>{household?.name || 'Home'} Setup</strong>
            </div>
            
            <div className="list-group" style={{ marginBottom: '16px' }}>
              <div className="list-item">
                <span className="list-label">Hub Status</span>
                <span>{hub ? 'Active' : 'Offline'}</span>
              </div>
              <div className="list-item">
                <span className="list-label">Flap Online</span>
                <span>{device ? 'Active' : 'Offline'}</span>
              </div>
              <div className="list-item">
                <span className="list-label">Flap Battery</span>
                <span>{flapBatteryLevel !== null ? `${flapBatteryLevel}%` : 'Unavailable'}</span>
              </div>
              <div className="list-item">
                <span className="list-label">Battery Voltage</span>
                <span>{flapBatteryVoltage !== null ? `${flapBatteryVoltage.toFixed(2)}V` : 'Unavailable'}</span>
              </div>
            </div>

            {flapBatteryLevel !== null && (
              <div className="battery-bar" aria-label={`Flap battery ${flapBatteryLevel}%`}>
                <div
                  className="battery-fill"
                  style={{
                    width: `${Math.max(0, Math.min(100, flapBatteryLevel))}%`,
                    background: flapBatteryLevel <= 20 ? 'var(--danger)' : flapBatteryLevel <= 40 ? 'var(--warning)' : 'var(--success)'
                  }}
                />
              </div>
            )}

            <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginBottom: "8px" }}>Users:</p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {household?.users?.map((u: any) => (
                <span key={u.id} className="user-pill">{u.user?.name}</span>
              ))}
            </div>

            <div className="address-setup">
              <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginBottom: "8px" }}>Solar Address</p>
              <div className="address-lock-row">
                <input
                  type="text"
                  className="input-field"
                  value={draftAddress}
                  onChange={e => setDraftAddress(e.target.value)}
                  placeholder="E.g., 123 Main St, Auckland, NZ"
                />
                <button
                  className="btn address-lock-btn"
                  disabled={!draftAddress.trim() || settingSolarAddress}
                  onClick={() => void handleSetSolarAddress()}
                >
                  {settingSolarAddress ? 'Saving...' : 'Set'}
                </button>
              </div>
            </div>
          </div>

          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <div className="card-header">
              <span>Curfew Control</span>
              <span>🕒</span>
            </div>
            <div className="curfew-compact-header">
              <div className="curfew-compact-copy">
                <strong>{curfewSummaryLabel}</strong>
                <p>
                  Active unlock <strong style={{ color: 'var(--text-primary)' }}>{currentAppliedUnlock || '--:--'}</strong>
                  {' '}and lock <strong style={{ color: 'var(--text-primary)' }}>{currentAppliedLock || '--:--'}</strong>.
                </p>
                <p>
                  Current timezone <strong style={{ color: 'var(--text-primary)' }}>{timeZoneLabel}</strong>.
                </p>
              </div>
              <button className="btn btn-ghost btn-inline-utility" onClick={() => setShowCurfewEditor(current => !current)}>
                {showCurfewEditor ? 'Hide Curfew Editor' : 'Edit Curfew'}
              </button>
            </div>

            {showCurfewEditor && (
              <>
                <div className="curfew-current-summary compact">
                  <p style={{ color: "var(--text-secondary)", fontSize: "0.82rem", marginBottom: "10px" }}>
                    Solar mode proposes times from sunrise and sunset. Manual mode lets you set times directly.
                  </p>

                  <div className="form-group" style={{ marginBottom: '12px' }}>
                    <label>Display Timezone</label>
                    <select
                      className="input-field"
                      value={smartSettings.timeZoneOverride || ''}
                      onChange={e => setSmartSettings((current) => ({ ...current, timeZoneOverride: e.target.value }))}
                    >
                      <option value="">Use Sure household timezone ({householdTimeZone})</option>
                      {TIME_ZONE_OPTIONS.map(timeZone => (
                        <option key={timeZone} value={timeZone}>{timeZone}</option>
                      ))}
                    </select>
                  </div>

                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', marginBottom: '12px' }}>
                    Sure API timezone: <strong style={{ color: 'var(--text-primary)' }}>{householdTimeZone}</strong>. All saved flap times are still written in UTC.
                  </p>

                  <div className="solar-lines" style={{ marginBottom: '0' }}>
                    <div className="solar-inline solar-inline-sun"><span className="solar-inline-name">{household?.name || 'Household'}</span> ☀️ {solarPreview?.sunrise || (solarLoading ? 'Loading...' : '--:--')}</div>
                    <div className="solar-inline solar-inline-sun"><span className="solar-inline-name">{household?.name || 'Household'}</span> <span className="solar-inline-icon solar-inline-icon-moon">🌒</span> {solarPreview?.sunset || (solarLoading ? 'Loading...' : '--:--')}</div>
                  </div>
                </div>

                <div className="solar-state-panel curfew-summary-panel" style={{ marginBottom: '16px' }}>
                  <span className="solar-state-title">Next Applied Times</span>
                  <div className="solar-preview-grid compact">
                    <div className="solar-preview-card">
                      <span className="solar-preview-label">🌙 Flap Lock</span>
                      <strong>{curfewMode === 'solar'
                        ? proposedSolarPreview?.adjustedLock || (solarLoading ? 'Loading...' : '--:--')
                        : (curfewEnabled ? lockTime || '--:--' : '--:--')}</strong>
                      {curfewMode === 'solar' && (
                        <div className="offset-stepper">
                          <button className="offset-btn" onClick={() => adjustSolarOffset('lockOffset', -1)} disabled={saving}>-</button>
                          <span className="offset-value">{smartSettings.lockOffset || 0} min</span>
                          <button className="offset-btn" onClick={() => adjustSolarOffset('lockOffset', 1)} disabled={saving}>+</button>
                        </div>
                      )}
                    </div>
                    <div className="solar-preview-card">
                      <span className="solar-preview-label">☀️ Flap Unlock</span>
                      <strong>{curfewMode === 'solar'
                        ? proposedSolarPreview?.adjustedUnlock || (solarLoading ? 'Loading...' : '--:--')
                        : (curfewEnabled ? unlockTime || '--:--' : '--:--')}</strong>
                      {curfewMode === 'solar' && (
                        <div className="offset-stepper">
                          <button className="offset-btn" onClick={() => adjustSolarOffset('unlockOffset', -1)} disabled={saving}>-</button>
                          <span className="offset-value">{smartSettings.unlockOffset || 0} min</span>
                          <button className="offset-btn" onClick={() => adjustSolarOffset('unlockOffset', 1)} disabled={saving}>+</button>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="solar-state-note">
                    {curfewMode === 'solar'
                      ? 'Changing offsets updates these next applied solar times only. Nothing is applied until you press Set New Times.'
                      : 'Manual mode shows the next times that will be applied when you save.'}
                  </p>
                </div>

                <div className="mode-grid" style={{ marginBottom: '16px' }}>
                  <button
                    className={`btn ${curfewMode === 'solar' ? '' : 'btn-subtle'}`}
                    onClick={() => setSmartSettings((current: any) => ({ ...current, enabled: true }))}
                    disabled={saving}
                    style={{
                      padding: '10px',
                      background: curfewMode === 'solar' ? 'var(--accent)' : 'var(--bg-panel)',
                      border: `1px solid ${curfewMode === 'solar' ? 'var(--accent)' : 'var(--border)'}`,
                      color: curfewMode === 'solar' ? 'white' : 'var(--text-primary)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span style={{ fontSize: '1.35rem' }}>☀️</span>
                    <span style={{ fontSize: '0.82rem' }}>Solar</span>
                  </button>
                  <button
                    className={`btn ${curfewMode === 'manual' ? '' : 'btn-subtle'}`}
                    onClick={() => setSmartSettings((current: any) => ({ ...current, enabled: false }))}
                    disabled={saving}
                    style={{
                      padding: '10px',
                      background: curfewMode === 'manual' ? 'var(--accent)' : 'var(--bg-panel)',
                      border: `1px solid ${curfewMode === 'manual' ? 'var(--accent)' : 'var(--border)'}`,
                      color: curfewMode === 'manual' ? 'white' : 'var(--text-primary)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span style={{ fontSize: '1.35rem' }}>🌙</span>
                    <span style={{ fontSize: '0.82rem' }}>Manual</span>
                  </button>
                </div>

                {curfewMode === 'manual' && (
                  <div className="form-grid compact-form-grid">
                    <div className="form-group check-group">
                      <label>Enable Manual Curfew</label>
                      <label className="toggle-switch">
                        <input type="checkbox" checked={curfewEnabled} onChange={e => setCurfewEnabled(e.target.checked)} />
                        <span className="slider"></span>
                      </label>
                    </div>
                    <div className="form-group">
                      <label>Lock Time (HH:MM)</label>
                      <input 
                        type="time" 
                        className="input-field" 
                        value={lockTime} 
                        onChange={e => setLockTime(e.target.value)} 
                        disabled={!curfewEnabled}
                      />
                    </div>
                    <div className="form-group">
                      <label>Unlock Time (HH:MM)</label>
                      <input 
                        type="time" 
                        className="input-field" 
                        value={unlockTime} 
                        onChange={e => setUnlockTime(e.target.value)}
                        disabled={!curfewEnabled}
                      />
                    </div>
                  </div>
                )}

                <div className="action-row" style={{ marginTop: '16px' }}>
                  <button className="btn" onClick={curfewMode === 'solar' ? handleSaveSmartCurfew : handleSaveManualCurfew} disabled={saving}>
                    {saving ? 'Saving...' : curfewMode === 'solar' ? 'Set New Times' : 'Set Manual Times'}
                  </button>
                </div>
                <p style={{ color: curfewMode === 'solar' ? "var(--success)" : "var(--text-secondary)", fontSize: "0.82rem", marginTop: "12px" }}>
                  {curfewMode === 'solar'
                    ? <>Solar mode is selected for <strong style={{ color: 'var(--text-primary)' }}>{solarPreview?.address || smartSettings.address}</strong> in <strong style={{ color: 'var(--text-primary)' }}>{timeZoneLabel}</strong>.</>
                    : <>Manual mode is selected.</>}
                </p>
              </>
            )}
          </div>

          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <div className="card-header">
              <span>History</span>
              <span>🕒</span>
            </div>

            {dailySummary?.today && (
              <div className="history-summary-grid" style={{ marginBottom: '14px' }}>
                <div className="history-summary-days">
                  {dailySummary.days.slice(0, 5).map((day) => {
                    const isExpanded = expandedSummaryDay === day.date
                    return (
                      <div key={day.date} className="history-summary-day-block">
                        <button
                          type="button"
                          className={`history-summary-day ${isExpanded ? 'expanded' : ''}`}
                          onClick={() => setExpandedSummaryDay(current => current === day.date ? null : day.date)}
                        >
                          <strong className="history-summary-day-label">{formatSummaryDateLabel(day.date)}</strong>
                          <span className="history-summary-day-value">Inside: <strong>{day.inside}</strong></span>
                          <span className="history-summary-day-value">Outside: <strong>{day.outside}</strong></span>
                          <span className={`history-summary-day-arrow ${isExpanded ? 'expanded' : ''}`} aria-hidden="true">▾</span>
                        </button>

                        {isExpanded && (
                          <div className="history-summary-detail">
                            <div className="history-summary-detail-head">
                              <span>State</span>
                              <span>From</span>
                              <span>To</span>
                              <span>Duration</span>
                            </div>
                            {day.periods.map((period, index) => (
                              <div key={`${day.date}-${index}`} className="history-summary-detail-row">
                                <span>{period.state}</span>
                                <span>{period.start}</span>
                                <span>{period.end}</span>
                                <strong>{period.duration}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
            
            <div className="timeline-container">
              {historyLoading && history.length === 0 ? (
                <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem" }}>Loading history...</p>
              ) : history.length === 0 ? (
                <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem" }}>No recent Sure events were returned.</p>
              ) : (
                <div className="timeline">
                  {history.map((event) => (
                    <div className="timeline-item" key={event.id}>
                      {event.type === -1 ? (
                        <div className="timeline-emoji-marker" aria-hidden="true">🪟</div>
                      ) : (
                        <div className={`timeline-dot ${event.tone}`}></div>
                      )}
                      <div className="timeline-content">
                        <div className="timeline-topline">
                          <strong>{event.title}</strong>
                          <span className="timeline-age">{formatElapsedSince(event.createdAt)}</span>
                        </div>
                        <p className="timeline-meta">{event.meta} • {formatEventTimestamp(event.createdAt, effectiveTimeZone)}</p>
                        <p className="timeline-detail">{event.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pagination-row">
              <button
                className="btn pagination-btn"
                disabled={historyLoading || historyPage <= 1}
                onClick={() => void fetchHistoryPage(historyPage - 1)}
              >
                Newer
              </button>
              <span className="pagination-label">
                Page {historyPage}{historyLoading ? ' • Loading...' : ''}
              </span>
              <button
                className="btn pagination-btn"
                disabled={historyLoading || !historyHasMore}
                onClick={() => void fetchHistoryPage(historyPage + 1)}
              >
                Older
              </button>
            </div>

            <p style={{ color: "var(--text-secondary)", fontSize: "0.8rem", marginTop: '12px' }}>
              Sure exposes movement events, flap mode changes, and flap state snapshots here. It does not currently expose a distinct “looked through the flap” event.
            </p>
          </div>

        </div>
      )}
    </div>
  )
}

export default App
