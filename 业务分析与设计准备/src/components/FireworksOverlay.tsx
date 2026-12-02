import { useEffect, useRef } from "react"

/** 烟花粒子属性 */
interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  alpha: number
  size: number
  decay: number
  color: string
}

const FIREWORK_COLORS = [
  "#19C59A",
  "#0E8F76",
  "#6EE7B7",
  "#38BDF8",
  "#60A5FA",
  "#F59E0B",
  "#FBBF24",
  "#EC4899",
  "#A78BFA",
]

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

/**
 * 轻量全屏烟花叠加层（pointer-events: none，不阻塞工作台操作）。
 * 挂载后围绕右上角提示与屏幕上空错峰燃放多波次烟花，粒子消散后自动回调卸载。
 */
export function FireworksOverlay({ onDone }: { onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const doneRef = useRef(false)

  useEffect(() => {
    const finish = () => {
      if (doneRef.current) return
      doneRef.current = true
      onDone()
    }

    if (prefersReducedMotion()) {
      finish()
      return
    }

    const canvas = canvasRef.current
    if (!canvas) {
      finish()
      return
    }
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      finish()
      return
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(window.innerWidth * dpr)
      canvas.height = Math.floor(window.innerHeight * dpr)
      canvas.style.width = `${window.innerWidth}px`
      canvas.style.height = `${window.innerHeight}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener("resize", resize)

    const particles: Particle[] = []
    const burst = (x: number, y: number, count: number, spread = 5.5) => {
      const palette = [
        FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)],
        FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)],
        "#FFFFFF",
      ]
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2
        const speed = Math.random() * spread + 1.8
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.6,
          alpha: 1,
          size: Math.random() * 2.8 + 1.4,
          decay: Math.random() * 0.014 + 0.011,
          color: palette[Math.floor(Math.random() * palette.length)],
        })
      }
    }

    const w = () => window.innerWidth
    const h = () => window.innerHeight

    // 首波：右上角激活 Toast 附近 + 左上呼应
    burst(w() * 0.85, h() * 0.13, 60, 5.2)
    burst(w() * 0.28, h() * 0.24, 50, 5.0)

    const timers: number[] = []
    // 次波：屏幕上空主绽放
    timers.push(window.setTimeout(() => burst(w() * 0.56, h() * 0.18, 72, 6.0), 220))
    // 尾波：右上角偏下与中左补花
    timers.push(
      window.setTimeout(() => {
        burst(w() * 0.77, h() * 0.26, 55, 5.2)
        burst(w() * 0.42, h() * 0.29, 45, 4.8)
      }, 460),
    )

    let allBurstsFired = false
    timers.push(
      window.setTimeout(() => {
        allBurstsFired = true
      }, 500),
    )

    // 最长兜底 4 秒卸载，避免异常情况下常驻
    timers.push(window.setTimeout(finish, 4000))

    let rafId = 0
    const loop = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i]
        p.vx *= 0.96
        p.vy = p.vy * 0.96 + 0.11
        p.x += p.vx
        p.y += p.vy
        p.alpha -= p.decay
        if (p.alpha <= 0) {
          particles.splice(i, 1)
          continue
        }
        ctx.save()
        ctx.globalAlpha = p.alpha
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.fillStyle = p.color
        ctx.shadowBlur = 8
        ctx.shadowColor = p.color
        ctx.fill()
        ctx.restore()
      }

      if (allBurstsFired && particles.length === 0) {
        finish()
        return
      }
      rafId = window.requestAnimationFrame(loop)
    }
    rafId = window.requestAnimationFrame(loop)

    return () => {
      window.cancelAnimationFrame(rafId)
      timers.forEach((t) => window.clearTimeout(t))
      window.removeEventListener("resize", resize)
    }
  }, [onDone])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1999,
        pointerEvents: "none",
      }}
    />
  )
}
