import './hero-scene.css'

const sparkles = Array.from({ length: 32 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 53 + 17) % 100}%`,
  delay: `${-(i % 8) * 0.45}s`,
}))

export default function HeroScene() {
  return (
    <div className="hero-scene" aria-hidden="true">
      <div className="hero-orb" />
      {sparkles.map((sparkle, i) => (
        <span key={i} className="hero-sparkle" style={{ left: sparkle.left, top: sparkle.top, animationDelay: sparkle.delay }} />
      ))}
    </div>
  )
}