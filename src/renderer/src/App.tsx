import { useEffect, useState } from 'react'
import type { AppState } from '@shared/types'
import { BubbleCardView } from './components/BubbleCardView'
import { BubbleView } from './components/BubbleView'
import { CaptureView } from './components/CaptureView'
import { GlassTooltipLayer } from './components/GlassControls'
import { MainWindowView } from './components/MainWindowView'
import { PetMenuView } from './components/PetMenuView'
import { PetSpeechView } from './components/PetSpeechView'
import { PetView } from './components/PetView'
import { SideWindowView } from './components/SideWindowView'

function applyTokens(state: AppState): void {
  document.documentElement.setAttribute('data-skin', state.skin)
  const alpha = state.opacity / 100
  const hasNativeGlass = state.material !== 'none'
  // 启用原生材质时降低浅色皮肤白色叠加浓度：Windows 浅色 DWM Acrylic 自带较重白雾，过高 CSS tint 会三层白叠加不透
  const windowTint = !hasNativeGlass
    ? 0.86
    : state.skin === 'mica'
      ? Math.min(0.24, Math.max(0.02, 0.02 + (alpha - 0.30) * 0.48))
      : Math.min(0.46, Math.max(0.18, 0.10 + alpha * 0.42))
  const itemA =
    state.skin === 'mica'
      ? Math.min(0.30, Math.max(0.10, 0.10 + (alpha - 0.30) * 0.44))
      : Math.max(0.08, Math.min(0.18, 0.05 + alpha * 0.15))
  const bubbleTint = !hasNativeGlass
    ? 0.86
    : state.skin === 'mica'
      ? Math.min(0.22, Math.max(0.02, 0.02 + (alpha - 0.30) * 0.44))
      : Math.min(0.44, Math.max(0.18, 0.10 + alpha * 0.40))
  document.documentElement.style.setProperty('--glass-alpha', alpha.toFixed(2))
  document.documentElement.style.setProperty('--window-tint-alpha', windowTint.toFixed(2))
  document.documentElement.style.setProperty('--bubble-tint-alpha', bubbleTint.toFixed(2))
  document.documentElement.style.setProperty('--item-alpha', itemA.toFixed(2))
}

function playSoftChime(urgent = false): void {
  try {
    const ctx = new AudioContext()
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    const notes = urgent
      ? [
          { f: 880, t: 0, dur: 0.16, peak: 0.24 },
          { f: 1174.7, t: 0.14, dur: 0.18, peak: 0.24 },
          { f: 880, t: 0.28, dur: 0.18, peak: 0.22 },
          { f: 880, t: 0.54, dur: 0.16, peak: 0.24 },
          { f: 1174.7, t: 0.68, dur: 0.18, peak: 0.24 },
          { f: 880, t: 0.82, dur: 0.24, peak: 0.22 }
        ]
      : [
          { f: 587.3, t: 0, dur: 0.38, peak: 0.15 },
          { f: 880, t: 0.11, dur: 0.38, peak: 0.15 }
        ]
    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = urgent ? 'triangle' : 'sine'
      osc.frequency.value = n.f
      const start = ctx.currentTime + n.t
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.linearRampToValueAtTime(n.peak, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + n.dur + 0.02)
    }
    // 播放完毕后释放 AudioContext，避免长期挂机触发 Chromium 上下文上限导致静音
    window.setTimeout(() => {
      void ctx.close().catch(() => {})
    }, urgent ? 1350 : 600)
  } catch {
    // 静音失败不阻塞主流程
  }
}

export default function App(): React.JSX.Element | null {
  const [state, setState] = useState<AppState | null>(null)
  const route = window.location.hash.replace(/^#/, '') || 'main'

  useEffect(() => {
    void window.reminnote.getState().then((initial) => {
      applyTokens(initial)
      setState(initial)
    })
    const offState = window.reminnote.onStateChange((next) => {
      applyTokens(next)
      setState(next)
    })
    const offChime = window.reminnote.onChime((urgent) => playSoftChime(Boolean(urgent)))
    return () => {
      offState()
      offChime()
    }
  }, [])

  if (!state) return null

  if (route === 'bubble') return <BubbleView state={state} />
  if (route === 'pet') return <PetView state={state} />
  if (route === 'pet-speech') {
    return (
      <>
        <PetSpeechView state={state} />
        <GlassTooltipLayer />
      </>
    )
  }
  if (route === 'pet-menu') {
    return (
      <>
        <PetMenuView state={state} />
        <GlassTooltipLayer />
      </>
    )
  }
  if (route === 'bubble-card') {
    return (
      <>
        <BubbleCardView state={state} />
        <GlassTooltipLayer />
      </>
    )
  }
  if (route === 'side') {
    return (
      <>
        <SideWindowView state={state} />
        <GlassTooltipLayer />
      </>
    )
  }
  if (route === 'capture') {
    return (
      <>
        <CaptureView state={state} />
        <GlassTooltipLayer />
      </>
    )
  }
  return (
    <>
      <MainWindowView state={state} />
      <GlassTooltipLayer />
    </>
  )
}
