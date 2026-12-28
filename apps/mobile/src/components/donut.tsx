import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'

/** Parts of a whole as a ring, with a small gap between them. */
export function Donut({ parts, size = 116, stroke = 19, children, label }: { parts: Array<{ value: number; color: string }>; size?: number; stroke?: number; children?: ReactNode; label: string }) {
  const r = (size - stroke) / 2
  const around = 2 * Math.PI * r
  const total = parts.reduce((sum, p) => sum + p.value, 0) || 1
  const gap = parts.length > 1 ? 2 : 0
  let from = 0
  return (
    <View accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        {parts.map((p, i) => {
          const length = (p.value / total) * around
          const offset = -from
          from += length
          return (
            <Circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={p.color}
              strokeWidth={stroke}
              strokeDasharray={`${Math.max(1, length - gap)} ${around}`}
              strokeDashoffset={offset}
            />
          )
        })}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } })
